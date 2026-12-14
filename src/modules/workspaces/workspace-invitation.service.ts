import type { Response } from "express";
import mongoose from "mongoose";
import { AppError } from "../../middleware/error-handler.js";
import type { Env } from "../../config/env.js";
import { hashPassword } from "../../utils/password.js";
import {
  createSession,
  setSessionCookie,
} from "../auth/session.service.js";
import { toPublicUser, type PublicUser } from "../users/user.mapper.js";
import { assertWorkspaceRole } from "../../database/tenant/tenant-access.js";
import { runInTransaction } from "../../database/transactions.js";
import { User } from "../users/user.model.js";
import {
  WorkspaceMembership,
  type WorkspaceRole,
} from "../memberships/membership.model.js";
import { Workspace } from "./workspace.model.js";
import {
  WorkspaceInvitation,
  type InvitationStatus,
  type WorkspaceInvitationDocument,
} from "./workspace-invitation.model.js";
import {
  generateInvitationToken,
  hashInvitationToken,
} from "../../utils/invitation-token.js";
import { getEnv } from "../../config/env.js";
import { createEmailService } from "../email/email.service.js";
import { userRequiresEmailVerification } from "../auth/account.service.js";
import {
  formatInvitationRoleLabel,
} from "../email/workspace-invitation-email.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type PublicWorkspaceInvitationPreview = {
  workspaceName: string;
  inviterName: string;
  invitedEmail: string;
  role: Exclude<WorkspaceRole, "owner">;
  roleLabel: string;
  expiresAt: string;
  status: InvitationStatus;
  actionable: boolean;
  accountExists: boolean;
};

export type PublicWorkspaceInvitation = {
  id: string;
  workspaceId: string;
  email: string;
  role: Exclude<WorkspaceRole, "owner">;
  status: InvitationStatus;
  expiresAt: string;
  invitedBy: string;
  createdAt: string;
  updatedAt: string;
};

function toPublicInvitation(
  invitation: WorkspaceInvitationDocument,
): PublicWorkspaceInvitation {
  return {
    id: invitation._id.toString(),
    workspaceId: invitation.workspaceId.toString(),
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt.toISOString(),
    invitedBy: invitation.invitedBy.toString(),
    createdAt: invitation.createdAt.toISOString(),
    updatedAt: invitation.updatedAt.toISOString(),
  };
}

export async function markExpiredPendingInvitations(
  workspaceId?: string,
): Promise<void> {
  const query: Record<string, unknown> = {
    status: "pending",
    expiresAt: { $lt: new Date() },
  };
  if (workspaceId) {
    query.workspaceId = workspaceId;
  }
  await WorkspaceInvitation.updateMany(query, { status: "expired" });
}

function getEmailService() {
  return createEmailService({ env: getEnv() });
}

export async function createWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  input: { email: string; role: Exclude<WorkspaceRole, "owner"> },
): Promise<{
  invitation: PublicWorkspaceInvitation;
  emailSent: boolean;
  token?: string;
}> {
  await assertWorkspaceRole(actorUserId, workspaceId, ["owner", "admin"]);

  const workspace = await Workspace.findOne({ _id: workspaceId, status: "active" });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  await markExpiredPendingInvitations(workspaceId);

  const existingMember = await User.findOne({ email: normalizedEmail }).lean();
  if (existingMember) {
    const activeMembership = await WorkspaceMembership.findOne({
      workspaceId,
      userId: existingMember._id,
      status: "active",
    });
    if (activeMembership) {
      throw new AppError("This user is already a member of the workspace", 409);
    }
  }

  const pending = await WorkspaceInvitation.findOne({
    workspaceId,
    email: normalizedEmail,
    status: "pending",
  });
  if (pending && pending.expiresAt > new Date()) {
    throw new AppError("An active invitation already exists for this email", 409);
  }

  const token = generateInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

  try {
    const invitation = await WorkspaceInvitation.create({
      workspaceId,
      email: normalizedEmail,
      role: input.role,
      tokenHash: hashInvitationToken(token),
      invitedBy: actorUserId,
      status: "pending",
      expiresAt,
    });

    const env = getEnv();
    const acceptUrl = `${env.FRONTEND_URL}/invite/setup?token=${encodeURIComponent(token)}`;
    const inviter = await User.findById(actorUserId).lean();

    let emailSent = false;
    try {
      await getEmailService().sendWorkspaceInvitationEmail({
        to: normalizedEmail,
        workspaceName: workspace.name,
        inviterName: inviter?.fullName?.trim() || "A teammate",
        role: input.role,
        acceptUrl,
        expiresAt,
      });
      emailSent = true;
    } catch (error) {
      if (env.EMAIL_PROVIDER === "resend") {
        invitation.status = "revoked";
        invitation.revokedAt = new Date();
        await invitation.save();
        throw error;
      }
    }

    const includeToken = env.EMAIL_PROVIDER === "console";

    return {
      invitation: toPublicInvitation(invitation),
      emailSent,
      token: includeToken ? token : undefined,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw new AppError("An active invitation already exists for this email", 409);
    }
    throw error;
  }
}

export async function listWorkspaceInvitations(
  actorUserId: string,
  workspaceId: string,
): Promise<PublicWorkspaceInvitation[]> {
  await assertWorkspaceRole(actorUserId, workspaceId, ["owner", "admin"]);
  await markExpiredPendingInvitations(workspaceId);

  const invitations = await WorkspaceInvitation.find({ workspaceId })
    .sort({ createdAt: -1 })
    .exec();

  return invitations.map(toPublicInvitation);
}

export async function resendWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  invitationId: string,
): Promise<{
  invitation: PublicWorkspaceInvitation;
  emailSent: boolean;
  token?: string;
}> {
  await assertWorkspaceRole(actorUserId, workspaceId, ["owner", "admin"]);
  await markExpiredPendingInvitations(workspaceId);

  if (!mongoose.isValidObjectId(invitationId)) {
    throw new AppError("Invitation not found", 404);
  }

  const workspace = await Workspace.findOne({ _id: workspaceId, status: "active" });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  const invitation = await WorkspaceInvitation.findOne({
    _id: invitationId,
    workspaceId,
    status: "pending",
  }).select("+tokenHash");

  if (!invitation || invitation.expiresAt.getTime() <= Date.now()) {
    throw new AppError("Invitation not found", 404);
  }

  const token = generateInvitationToken();
  invitation.tokenHash = hashInvitationToken(token);
  invitation.expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  await invitation.save();

  const env = getEnv();
  const acceptUrl = `${env.FRONTEND_URL}/invite/setup?token=${encodeURIComponent(token)}`;
  const inviter = await User.findById(actorUserId).lean();

  let emailSent = false;
  try {
    await getEmailService().sendWorkspaceInvitationEmail({
      to: invitation.email,
      workspaceName: workspace.name,
      inviterName: inviter?.fullName?.trim() || "A teammate",
      role: invitation.role,
      acceptUrl,
      expiresAt: invitation.expiresAt,
    });
    emailSent = true;
  } catch (error) {
    if (env.EMAIL_PROVIDER === "resend") {
      throw error;
    }
  }

  return {
    invitation: toPublicInvitation(invitation),
    emailSent,
    token: env.EMAIL_PROVIDER === "console" ? token : undefined,
  };
}

export async function revokeWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  invitationId: string,
): Promise<PublicWorkspaceInvitation> {
  await assertWorkspaceRole(actorUserId, workspaceId, ["owner", "admin"]);

  if (!mongoose.isValidObjectId(invitationId)) {
    throw new AppError("Invitation not found", 404);
  }

  const invitation = await WorkspaceInvitation.findOne({
    _id: invitationId,
    workspaceId,
    status: "pending",
  });

  if (!invitation) {
    throw new AppError("Invitation not found", 404);
  }

  invitation.status = "revoked";
  invitation.revokedAt = new Date();
  await invitation.save();

  return toPublicInvitation(invitation);
}

export async function removeWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  invitationId: string,
): Promise<void> {
  await assertWorkspaceRole(actorUserId, workspaceId, ["owner", "admin"]);

  if (!mongoose.isValidObjectId(invitationId)) {
    throw new AppError("Invitation not found", 404);
  }

  const invitation = await WorkspaceInvitation.findOne({
    _id: invitationId,
    workspaceId,
  });

  if (!invitation) {
    throw new AppError("Invitation not found", 404);
  }

  if (invitation.status === "pending") {
    invitation.status = "revoked";
    invitation.revokedAt = new Date();
    await invitation.save();
    return;
  }

  if (invitation.status === "accepted") {
    throw new AppError(
      "This user has already joined. Remove them from the members list instead.",
      409,
    );
  }

  await invitation.deleteOne();
}

function invitationEmailMismatchMessage(invitedEmail: string): string {
  return `This invitation was sent to ${invitedEmail}. Please sign in using that email address.`;
}

async function loadInvitationContext(invitation: WorkspaceInvitationDocument) {
  const workspace = await Workspace.findOne({
    _id: invitation.workspaceId,
    status: "active",
  });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }
  const inviter = await User.findById(invitation.invitedBy).lean();
  return {
    workspace,
    inviterName: inviter?.fullName?.trim() || "A teammate",
  };
}

async function findInvitationByToken(token: string) {
  const invitation = await WorkspaceInvitation.findOne({
    tokenHash: hashInvitationToken(token),
  }).select("+tokenHash");

  if (!invitation) {
    throw new AppError("Invalid or expired invitation", 404);
  }

  if (
    invitation.status === "pending" &&
    invitation.expiresAt.getTime() <= Date.now()
  ) {
    invitation.status = "expired";
    await invitation.save();
  }

  return invitation;
}

async function findPendingInvitationByToken(token: string) {
  const invitation = await findInvitationByToken(token);

  if (invitation.status !== "pending") {
    if (invitation.status === "expired") {
      throw new AppError(
        "This invitation has expired. Please request a new invitation.",
        404,
      );
    }
    throw new AppError(
      invitation.status === "accepted"
        ? "You have already accepted this invitation."
        : invitation.status === "declined"
          ? "You have declined this workspace invitation."
          : "This invitation is no longer available.",
      409,
    );
  }

  if (invitation.expiresAt.getTime() <= Date.now()) {
    invitation.status = "expired";
    await invitation.save();
    throw new AppError(
      "This invitation has expired. Please request a new invitation.",
      404,
    );
  }

  await loadInvitationContext(invitation);
  return invitation;
}

export async function getWorkspaceInvitationPreview(
  token: string,
): Promise<PublicWorkspaceInvitationPreview> {
  const invitation = await findInvitationByToken(token);
  const { workspace, inviterName } = await loadInvitationContext(invitation);

  const actionable =
    invitation.status === "pending" &&
    invitation.expiresAt.getTime() > Date.now();

  const accountExists = Boolean(
    await User.findOne({ email: invitation.email }).select("_id").lean(),
  );

  return {
    workspaceName: workspace.name,
    inviterName,
    invitedEmail: invitation.email,
    role: invitation.role,
    roleLabel: formatInvitationRoleLabel(invitation.role),
    expiresAt: invitation.expiresAt.toISOString(),
    status: invitation.status,
    actionable,
    accountExists,
  };
}

function displayNameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? email;
  return local
    .replace(/[._-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export async function registerAccountFromInvitation(
  input: { token: string; password: string },
  res: Response,
  env: Env,
): Promise<{
  user: PublicUser;
  workspaceId: string;
  role: WorkspaceRole;
}> {
  const invitation = await findPendingInvitationByToken(input.token);
  const email = invitation.email;

  const existing = await User.findOne({ email }).select("_id");
  if (existing) {
    throw new AppError(
      "An account already exists for this email. Sign in to accept the invitation.",
      409,
    );
  }

  const passwordHash = await hashPassword(input.password);
  const user = await User.create({
    fullName: displayNameFromEmail(email),
    email,
    passwordHash,
    isActive: true,
    emailVerified: true,
  });

  const session = await createSession(
    user._id.toString(),
    env.SESSION_TTL_SECONDS,
  );
  setSessionCookie(res, env, session.token, session.expiresAt);

  const acceptance = await finalizeInvitationAcceptance(
    invitation,
    user._id.toString(),
  );

  const refreshed = await User.findById(user._id);
  if (!refreshed) {
    throw new AppError("Unable to create account", 500);
  }

  return {
    user: toPublicUser(refreshed),
    workspaceId: acceptance.workspaceId,
    role: acceptance.role,
  };
}

export type PublicMyPendingInvitation = {
  invitationId: string;
  workspaceId: string;
  workspaceName: string;
  role: Exclude<WorkspaceRole, "owner">;
  roleLabel: string;
  expiresAt: string;
};

export async function userHasPendingWorkspaceInvitation(
  userEmail: string,
): Promise<boolean> {
  const normalizedEmail = userEmail.trim().toLowerCase();
  await markExpiredPendingInvitations();
  const pending = await WorkspaceInvitation.exists({
    email: normalizedEmail,
    status: "pending",
    expiresAt: { $gt: new Date() },
  });
  return Boolean(pending);
}

export async function listMyPendingWorkspaceInvitations(
  userEmail: string,
): Promise<PublicMyPendingInvitation[]> {
  const normalizedEmail = userEmail.trim().toLowerCase();
  await markExpiredPendingInvitations();

  const invitations = await WorkspaceInvitation.find({
    email: normalizedEmail,
    status: "pending",
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .lean();

  const results: PublicMyPendingInvitation[] = [];

  for (const invitation of invitations) {
    const workspace = await Workspace.findOne({
      _id: invitation.workspaceId,
      status: "active",
    }).lean();
    if (!workspace) {
      continue;
    }
    results.push({
      invitationId: invitation._id.toString(),
      workspaceId: workspace._id.toString(),
      workspaceName: workspace.name,
      role: invitation.role,
      roleLabel: formatInvitationRoleLabel(invitation.role),
      expiresAt: invitation.expiresAt.toISOString(),
    });
  }

  return results;
}

async function finalizeInvitationAcceptance(
  invitation: WorkspaceInvitationDocument,
  userId: string,
): Promise<{ workspaceId: string; role: WorkspaceRole }> {
  const existing = await WorkspaceMembership.findOne({
    workspaceId: invitation.workspaceId,
    userId,
    status: "active",
  });
  if (existing) {
    invitation.status = "accepted";
    invitation.acceptedAt = new Date();
    await invitation.save();
    return {
      workspaceId: invitation.workspaceId.toString(),
      role: existing.role,
    };
  }

  return runInTransaction(async (session) => {
    await WorkspaceMembership.create(
      [
        {
          workspaceId: invitation.workspaceId,
          userId,
          role: invitation.role,
          status: "active",
          joinedAt: new Date(),
        },
      ],
      { session },
    );

    invitation.status = "accepted";
    invitation.acceptedAt = new Date();
    await invitation.save({ session });

    return {
      workspaceId: invitation.workspaceId.toString(),
      role: invitation.role,
    };
  });
}

async function assertUserCanAcceptInvitation(
  userId: string,
  userEmail: string,
  invitation: WorkspaceInvitationDocument,
): Promise<void> {
  const normalizedEmail = userEmail.trim().toLowerCase();
  if (normalizedEmail !== invitation.email) {
    throw new AppError(invitationEmailMismatchMessage(invitation.email), 403, {
      details: [{ field: "email", message: invitation.email }],
    });
  }

  const user = await User.findById(userId).select("googleId emailVerified");
  if (!user) {
    throw new AppError("Unauthorized", 401);
  }
  if (userRequiresEmailVerification(user)) {
    throw new AppError(
      "Please verify your email address to accept this invitation.",
      403,
      {
        details: [{ field: "emailVerified", message: "required" }],
      },
    );
  }
}

export async function acceptWorkspaceInvitation(
  userId: string,
  userEmail: string,
  token: string,
): Promise<{ workspaceId: string; role: WorkspaceRole }> {
  const invitation = await findPendingInvitationByToken(token);
  await assertUserCanAcceptInvitation(userId, userEmail, invitation);
  return finalizeInvitationAcceptance(invitation, userId);
}

export async function acceptWorkspaceInvitationById(
  userId: string,
  userEmail: string,
  invitationId: string,
): Promise<{ workspaceId: string; role: WorkspaceRole }> {
  if (!mongoose.isValidObjectId(invitationId)) {
    throw new AppError("Invitation not found", 404);
  }

  await markExpiredPendingInvitations();

  const invitation = await WorkspaceInvitation.findOne({
    _id: invitationId,
    status: "pending",
    expiresAt: { $gt: new Date() },
  });

  if (!invitation) {
    throw new AppError("Invitation not found", 404);
  }

  const workspace = await Workspace.findOne({
    _id: invitation.workspaceId,
    status: "active",
  });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  await assertUserCanAcceptInvitation(userId, userEmail, invitation);
  return finalizeInvitationAcceptance(invitation, userId);
}

export async function declineWorkspaceInvitation(
  _userId: string,
  userEmail: string,
  token: string,
): Promise<void> {
  const invitation = await findPendingInvitationByToken(token);

  const normalizedEmail = userEmail.trim().toLowerCase();
  if (normalizedEmail !== invitation.email) {
    throw new AppError(invitationEmailMismatchMessage(invitation.email), 403, {
      details: [{ field: "email", message: invitation.email }],
    });
  }

  invitation.status = "declined";
  invitation.declinedAt = new Date();
  await invitation.save();
}