import type { ClientSession } from "mongoose";
import { AppError } from "../../middleware/error-handler.js";
import { runInTransaction } from "../../database/transactions.js";
import {
  assertActiveWorkspaceMembership,
  assertWorkspaceRole,
} from "../../database/tenant/tenant-access.js";
import { buildSlugCandidate, slugifyName } from "../../utils/slug.js";
import { User } from "../users/user.model.js";
import {
  WorkspaceMembership,
  type MembershipStatus,
  type WorkspaceRole,
} from "../memberships/membership.model.js";
import { Workspace, type WorkspaceDocument } from "./workspace.model.js";
import {
  WorkspaceInvitation,
  type InvitationStatus,
} from "./workspace-invitation.model.js";
import {
  markExpiredPendingInvitations,
  userHasPendingWorkspaceInvitation,
} from "./workspace-invitation.service.js";
import type { CreateWorkspaceInput, UpdateWorkspaceInput } from "./workspace.validation.js";
import { assertUserEmailVerifiedForWorkspaceAction } from "../auth/account.service.js";

export type PublicWorkspace = {
  id: string;
  name: string;
  slug: string;
  description: string;
  ownerId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type WorkspaceMemberStatus =
  | MembershipStatus
  | "pending"
  | "declined"
  | "expired"
  | "revoked";

export type PublicWorkspaceMember = {
  userId: string | null;
  invitationId?: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  membershipStatus: WorkspaceMemberStatus;
  joinedAt: string | null;
};

function invitationStatusToMemberStatus(
  status: InvitationStatus,
): WorkspaceMemberStatus {
  if (status === "accepted") {
    return "active";
  }
  return status;
}

function toPublicWorkspace(workspace: WorkspaceDocument): PublicWorkspace {
  return {
    id: workspace._id.toString(),
    name: workspace.name,
    slug: workspace.slug,
    description: workspace.description ?? "",
    ownerId: workspace.ownerId.toString(),
    status: workspace.status,
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
  };
}

async function allocateUniqueSlug(
  baseName: string,
  session?: ClientSession,
): Promise<string> {
  const baseSlug = slugifyName(baseName);

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = buildSlugCandidate(baseSlug, attempt);
    const query = Workspace.exists({ slug: candidate });
    const exists = session ? await query.session(session) : await query;
    if (!exists) {
      return candidate;
    }
  }

  throw new AppError("Unable to generate a unique workspace slug", 500);
}

export async function createWorkspaceForUser(
  userId: string,
  input: CreateWorkspaceInput,
): Promise<PublicWorkspace> {
  await assertUserEmailVerifiedForWorkspaceAction(userId);
  const user = await User.findById(userId).select("email");
  if (user && (await userHasPendingWorkspaceInvitation(user.email))) {
    throw new AppError(
      "You have a pending workspace invitation. Accept it to join your team workspace instead of creating a new one.",
      409,
    );
  }
  try {
    return await runInTransaction(async (session) => {
      const slug = await allocateUniqueSlug(input.name, session);

      const [workspace] = await Workspace.create(
        [
          {
            name: input.name.trim(),
            slug,
            description: input.description?.trim() ?? "",
            ownerId: userId,
            status: "active",
          },
        ],
        { session },
      );

      if (!workspace) {
        throw new AppError("Unable to create workspace", 500);
      }

      await WorkspaceMembership.create(
        [
          {
            workspaceId: workspace._id,
            userId,
            role: "owner",
            status: "active",
            joinedAt: new Date(),
          },
        ],
        { session },
      );

      return toPublicWorkspace(workspace);
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw new AppError("Unable to create workspace due to a conflict", 409);
    }
    throw error;
  }
}

export async function listWorkspacesForUser(
  userId: string,
): Promise<PublicWorkspace[]> {
  const memberships = await WorkspaceMembership.find({
    userId,
    status: "active",
  })
    .select("workspaceId")
    .lean();

  const workspaceIds = memberships.map((item) => item.workspaceId);

  const workspaces = await Workspace.find({
    _id: { $in: workspaceIds },
    status: "active",
  })
    .sort({ createdAt: -1 })
    .exec();

  return workspaces.map(toPublicWorkspace);
}

export async function getWorkspaceForMember(
  userId: string,
  workspaceId: string,
): Promise<PublicWorkspace> {
  await assertActiveWorkspaceMembership(userId, workspaceId);

  const workspace = await Workspace.findOne({
    _id: workspaceId,
    status: "active",
  });

  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  return toPublicWorkspace(workspace);
}

export async function updateWorkspaceForMember(
  userId: string,
  workspaceId: string,
  input: UpdateWorkspaceInput,
): Promise<PublicWorkspace> {
  await assertWorkspaceRole(userId, workspaceId, ["owner", "admin"]);

  const workspace = await Workspace.findOne({
    _id: workspaceId,
    status: "active",
  });

  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  if (input.name !== undefined) {
    workspace.name = input.name.trim();
  }
  if (input.description !== undefined) {
    workspace.description = input.description.trim();
  }

  await workspace.save();
  return toPublicWorkspace(workspace);
}

export async function suspendWorkspaceForOwner(
  userId: string,
  workspaceId: string,
): Promise<void> {
  await assertWorkspaceRole(userId, workspaceId, ["owner"]);

  const workspace = await Workspace.findOne({
    _id: workspaceId,
    status: "active",
  });

  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  workspace.status = "suspended";
  await workspace.save();

  await WorkspaceMembership.updateMany(
    { workspaceId, status: "active" },
    { status: "inactive" },
  );
}

export async function listWorkspaceMembersForUser(
  userId: string,
  workspaceId: string,
): Promise<PublicWorkspaceMember[]> {
  await assertActiveWorkspaceMembership(userId, workspaceId);
  await markExpiredPendingInvitations(workspaceId);

  const memberships = await WorkspaceMembership.find({
    workspaceId,
    status: { $in: ["active", "inactive"] },
  })
    .sort({ joinedAt: 1 })
    .lean();

  const userIds = memberships.map((membership) => membership.userId);
  const users = await User.find({ _id: { $in: userIds } }).lean();
  const usersById = new Map(users.map((user) => [user._id.toString(), user]));

  const members: PublicWorkspaceMember[] = [];

  for (const membership of memberships) {
    const memberUser = usersById.get(membership.userId.toString());
    if (!memberUser) {
      continue;
    }
    members.push({
      userId: memberUser._id.toString(),
      fullName: memberUser.fullName,
      email: memberUser.email,
      role: membership.role,
      membershipStatus: membership.status,
      joinedAt: membership.joinedAt.toISOString(),
    });
  }

  const pendingInvites = await WorkspaceInvitation.find({
    workspaceId,
    status: "pending",
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .lean();

  for (const invitation of pendingInvites) {
    members.push({
      userId: null,
      invitationId: invitation._id.toString(),
      fullName: displayNameFromEmail(invitation.email),
      email: invitation.email,
      role: invitation.role,
      membershipStatus: "pending",
      joinedAt: null,
    });
  }

  const closedInvites = await WorkspaceInvitation.find({
    workspaceId,
    status: { $in: ["declined", "expired", "revoked"] },
  })
    .sort({ updatedAt: -1 })
    .lean();

  for (const invitation of closedInvites) {
    members.push({
      userId: null,
      invitationId: invitation._id.toString(),
      fullName: displayNameFromEmail(invitation.email),
      email: invitation.email,
      role: invitation.role,
      membershipStatus: invitationStatusToMemberStatus(invitation.status),
      joinedAt: null,
    });
  }

  return members;
}

function displayNameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? email;
  return local
    .replace(/[._-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
