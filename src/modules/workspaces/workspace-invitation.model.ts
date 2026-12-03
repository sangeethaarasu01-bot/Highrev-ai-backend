import mongoose, { Schema, type HydratedDocument, type Model, Types } from "mongoose";
import type { WorkspaceRole } from "../memberships/membership.model.js";

export type InvitationStatus =
  | "pending"
  | "accepted"
  | "revoked"
  | "declined"
  | "expired";

export type WorkspaceInvitationDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  email: string;
  role: Exclude<WorkspaceRole, "owner">;
  tokenHash: string;
  invitedBy: Types.ObjectId;
  status: InvitationStatus;
  expiresAt: Date;
  acceptedAt?: Date;
  revokedAt?: Date;
  declinedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const workspaceInvitationSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 320 },
    role: {
      type: String,
      required: true,
      enum: ["admin", "member"],
    },
    tokenHash: { type: String, required: true, unique: true, select: false },
    invitedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: {
      type: String,
      required: true,
      enum: ["pending", "accepted", "revoked", "declined", "expired"],
      default: "pending",
    },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date },
    revokedAt: { type: Date },
    declinedAt: { type: Date },
  },
  { timestamps: true },
);

workspaceInvitationSchema.index(
  { workspaceId: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "pending" },
  },
);
workspaceInvitationSchema.index({ expiresAt: 1 });

export const WorkspaceInvitation: Model<WorkspaceInvitationDocument> =
  mongoose.models.WorkspaceInvitation ??
  mongoose.model<WorkspaceInvitationDocument>(
    "WorkspaceInvitation",
    workspaceInvitationSchema,
  );