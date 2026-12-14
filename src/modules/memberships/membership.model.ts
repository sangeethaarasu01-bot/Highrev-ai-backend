import mongoose, { Schema, type HydratedDocument, type Model, Types } from "mongoose";

export type WorkspaceRole = "owner" | "admin" | "member";
export type MembershipStatus = "active" | "inactive";

export type MembershipDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  userId: Types.ObjectId;
  role: WorkspaceRole;
  status: MembershipStatus;
  joinedAt: Date;
  removedAt?: Date;
  removedByUserId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

const membershipSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: {
      type: String,
      required: true,
      enum: ["owner", "admin", "member"],
    },
    status: {
      type: String,
      required: true,
      enum: ["active", "inactive"],
      default: "active",
    },
    joinedAt: { type: Date, required: true, default: Date.now },
    removedAt: { type: Date },
    removedByUserId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

membershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1 });

export const WorkspaceMembership: Model<MembershipDocument> =
  mongoose.models.WorkspaceMembership ??
  mongoose.model<MembershipDocument>("WorkspaceMembership", membershipSchema);