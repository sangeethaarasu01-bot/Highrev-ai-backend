import mongoose from "mongoose";
import { AppError } from "../../middleware/error-handler.js";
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

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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
    const acceptUrl = `${env.FRONTEND_URL}/invite/accept?token=${encodeURIComponent(token)}`;
    const inviter = await User.findById(actorUserId).lean();

    let emailSent = false;
    try {
      await getEmailService().sendWorkspaceInvitationEmail({
        to: normalizedEmail,
        workspaceName: workspace.name,
        inviterName: inviter?.fullName?.trim() || "A teammate",
        role: input.role,
        acceptUrl,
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

async function findPendingInvitationByToken(token: string) {
  const invitation = await WorkspaceInvitation.findOne({
    tokenHash: hashInvitationToken(token),
    status: "pending",
  }).select("+tokenHash");

  if (!invitation) {
    throw new AppError("Invalid or expired invitation", 404);
  }

  if (invitation.expiresAt.getTime() <= Date.now()) {
    invitation.status = "expired";
    await invitation.save();
    throw new AppError("Invalid or expired invitation", 404);
  }

  const workspace = await Workspace.findOne({
    _id: invitation.workspaceId,
    status: "active",
  });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  return invitation;
}

export async function acceptWorkspaceInvitation(
  userId: string,
  userEmail: string,
  token: string,
): Promise<{ workspaceId: string; role: WorkspaceRole }> {
  const invitation = await findPendingInvitationByToken(token);

  const normalizedEmail = userEmail.trim().toLowerCase();
  if (normalizedEmail !== invitation.email) {
    throw new AppError(
      "This invitation was sent to a different email address",
      403,
    );
  }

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

export async function declineWorkspaceInvitation(
  _userId: string,
  userEmail: string,
  token: string,
): Promise<void> {
  const invitation = await findPendingInvitationByToken(token);

  const normalizedEmail = userEmail.trim().toLowerCase();
  if (normalizedEmail !== invitation.email) {
    throw new AppError(
      "This invitation was sent to a different email address",
      403,
    );
  }

  invitation.status = "declined";
  invitation.declinedAt = new Date();
  await invitation.save();
}