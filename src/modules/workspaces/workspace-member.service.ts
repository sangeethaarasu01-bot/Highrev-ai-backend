import mongoose, { type ClientSession } from "mongoose";
import { AppError } from "../../middleware/error-handler.js";
import { runInTransaction } from "../../database/transactions.js";
import {
  assertActiveWorkspaceMembership,
  assertWorkspaceRole,
} from "../../database/tenant/tenant-access.js";
import {
  WorkspaceMembership,
  type WorkspaceRole,
} from "../memberships/membership.model.js";
import { Workspace } from "./workspace.model.js";
import type { PublicWorkspaceMember } from "./workspace.service.js";
import { User } from "../users/user.model.js";

const ASSIGNABLE_ROLES = new Set<WorkspaceRole>(["admin", "member"]);

export async function updateWorkspaceMemberRole(
  actorUserId: string,
  workspaceId: string,
  targetUserId: string,
  nextRole: WorkspaceRole,
): Promise<PublicWorkspaceMember> {
  if (!ASSIGNABLE_ROLES.has(nextRole)) {
    throw new AppError("Invalid workspace role", 400);
  }

  if (!mongoose.isValidObjectId(targetUserId)) {
    throw new AppError("Member not found", 404);
  }

  const actorMembership = await assertWorkspaceRole(actorUserId, workspaceId, [
    "owner",
    "admin",
  ]);

  const workspace = await Workspace.findOne({ _id: workspaceId, status: "active" });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  const targetMembership = await WorkspaceMembership.findOne({
    workspaceId,
    userId: targetUserId,
    status: "active",
  });

  if (!targetMembership) {
    throw new AppError("Member not found", 404);
  }

  if (targetMembership.role === "owner") {
    throw new AppError("The workspace owner role cannot be modified", 403);
  }

  if (actorMembership.role === "admin" && targetMembership.role === "admin") {
    throw new AppError("Insufficient workspace permissions", 403);
  }

  const ownerCount = await WorkspaceMembership.countDocuments({
    workspaceId,
    role: "owner",
    status: "active",
  });
  if (ownerCount < 1) {
    throw new AppError("The workspace must retain at least one owner", 403);
  }

  targetMembership.role = nextRole;
  await targetMembership.save();

  await assertActiveWorkspaceMembership(actorUserId, workspaceId);

  const memberUser = await User.findById(targetUserId);
  if (!memberUser) {
    throw new AppError("Member not found", 404);
  }

  return {
    userId: memberUser._id.toString(),
    fullName: memberUser.fullName,
    email: memberUser.email,
    role: targetMembership.role,
    membershipStatus: targetMembership.status,
    joinedAt: targetMembership.joinedAt.toISOString(),
  };
}

export async function removeWorkspaceMember(
  actorUserId: string,
  workspaceId: string,
  targetUserId: string,
): Promise<void> {
  if (!mongoose.isValidObjectId(targetUserId)) {
    throw new AppError("Member not found", 404);
  }

  const isSelfRemoval = targetUserId === actorUserId;

  const actorMembership = isSelfRemoval
    ? await assertActiveWorkspaceMembership(actorUserId, workspaceId)
    : await assertWorkspaceRole(actorUserId, workspaceId, ["owner", "admin"]);

  const workspace = await Workspace.findOne({ _id: workspaceId, status: "active" });
  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  const targetMembership = await WorkspaceMembership.findOne({
    workspaceId,
    userId: targetUserId,
    status: "active",
  });

  if (!targetMembership) {
    throw new AppError("Member not found", 404);
  }

  if (targetMembership.role === "owner") {
    throw new AppError("Transfer workspace ownership before removing the owner", 403);
  }

  if (!isSelfRemoval) {
    if (actorMembership.role === "admin" && targetMembership.role === "admin") {
      throw new AppError("Insufficient workspace permissions", 403);
    }
  }

  targetMembership.status = "inactive";
  targetMembership.removedAt = new Date();
  targetMembership.removedByUserId = new mongoose.Types.ObjectId(actorUserId);
  await targetMembership.save();
}

export async function transferWorkspaceOwnership(
  actorUserId: string,
  workspaceId: string,
  newOwnerUserId: string,
): Promise<{ workspaceId: string; newOwnerUserId: string }> {
  if (!mongoose.isValidObjectId(newOwnerUserId)) {
    throw new AppError("Member not found", 404);
  }

  await assertWorkspaceRole(actorUserId, workspaceId, ["owner"]);

  if (newOwnerUserId === actorUserId) {
    throw new AppError("Select a different member to transfer ownership", 400);
  }

  return runInTransaction(async (session: ClientSession) => {
    const workspace = await Workspace.findOne({
      _id: workspaceId,
      status: "active",
    }).session(session);
    if (!workspace) {
      throw new AppError("Workspace not found", 404);
    }

    const currentOwnerMembership = await WorkspaceMembership.findOne({
      workspaceId,
      userId: actorUserId,
      role: "owner",
      status: "active",
    }).session(session);
    if (!currentOwnerMembership) {
      throw new AppError("Insufficient workspace permissions", 403);
    }

    const targetMembership = await WorkspaceMembership.findOne({
      workspaceId,
      userId: newOwnerUserId,
      status: "active",
    }).session(session);
    if (!targetMembership) {
      throw new AppError("Member not found", 404);
    }

    if (targetMembership.role === "owner") {
      return { workspaceId, newOwnerUserId };
    }

    currentOwnerMembership.role = "admin";
    targetMembership.role = "owner";
    workspace.ownerId = targetMembership.userId;

    await currentOwnerMembership.save({ session });
    await targetMembership.save({ session });
    await workspace.save({ session });

    return { workspaceId, newOwnerUserId };
  });
}