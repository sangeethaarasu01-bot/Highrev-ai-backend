import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_ORIGINAL_FILENAME_MAX_LENGTH,
  PROJECT_PROMPT_MAX_LENGTH,
  PROJECT_STATUSES,
  type ProjectStatus,
} from "./project.constants.js";

export type ProjectDocumentFile = {
  _id: Types.ObjectId;
  originalName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: Date;
};

const projectDocumentSchema = new Schema(
  {
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: PROJECT_ORIGINAL_FILENAME_MAX_LENGTH,
    },
    storageKey: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, trim: true, maxlength: 180 },
    fileSize: { type: Number, required: true, min: 1 },
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: true },
);

const projectSchema = new Schema(
  {
    projectName: {
      type: String,
      required: true,
      trim: true,
      maxlength: PROJECT_NAME_MAX_LENGTH,
    },
    projectPrompt: {
      type: String,
      required: true,
      trim: true,
      maxlength: PROJECT_PROMPT_MAX_LENGTH,
    },
    status: {
      type: String,
      required: true,
      enum: PROJECT_STATUSES,
      default: "active",
      index: true,
    },
    documents: { type: [projectDocumentSchema], default: [] },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

projectSchema.index({ workspaceId: 1, createdAt: -1 });
projectSchema.index({ workspaceId: 1, createdBy: 1, createdAt: -1 });

export type ProjectDocument = HydratedDocument<{
  projectName: string;
  projectPrompt: string;
  status: ProjectStatus;
  documents: Types.DocumentArray<ProjectDocumentFile>;
  workspaceId: Types.ObjectId;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

export const Project: Model<ProjectDocument> =
  mongoose.models.Project ?? mongoose.model<ProjectDocument>("Project", projectSchema);
