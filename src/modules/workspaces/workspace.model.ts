import mongoose, { Schema, type HydratedDocument, type Model, Types } from "mongoose";

export type WorkspaceStatus = "active" | "suspended";

export type WorkspaceDocument = HydratedDocument<{
  name: string;
  slug: string;
  description: string;
  ownerId: Types.ObjectId;
  status: WorkspaceStatus;
  createdAt: Date;
  updatedAt: Date;
}>;

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: {
      type: String,
      required: true,
      enum: ["active", "suspended"],
      default: "active",
    },
  },
  { timestamps: true },
);

export const Workspace: Model<WorkspaceDocument> =
  mongoose.models.Workspace ??
  mongoose.model<WorkspaceDocument>("Workspace", workspaceSchema);