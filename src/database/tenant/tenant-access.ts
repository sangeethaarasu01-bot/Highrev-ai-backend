import mongoose from "mongoose";
import { AppError } from "../../middleware/error-handler.js";
import {
  WorkspaceMembership,
  type MembershipDocument,
  type WorkspaceRole,
} from "../../modules/memberships/membership.model.js";

export async function assertActiveWorkspaceMembership(
  userId: string,
  workspaceId: string,
): Promise<MembershipDocument> {
  if (!mongoose.isValidObjectId(workspaceId)) {
    throw new AppError("Workspace not found", 404);
  }

  const membership = await WorkspaceMembership.findOne({
    workspaceId,
    userId,
    status: "active",
  });

  if (!membership) {
    throw new AppError("You do not have access to this workspace", 403);
  }

  return membership;
}

export async function assertWorkspaceRole(
  userId: string,
  workspaceId: string,
  allowedRoles: WorkspaceRole[],
): Promise<MembershipDocument> {
  const membership = await assertActiveWorkspaceMembership(userId, workspaceId);

  if (!allowedRoles.includes(membership.role)) {
    throw new AppError("Insufficient workspace permissions", 403);
  }

  return membership;
}