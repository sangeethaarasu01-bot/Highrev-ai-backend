import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  ARTIFACT_ACTIONS,
  ARTIFACT_CATEGORIES,
  ARTIFACT_KINDS,
  ARTIFACT_REVIEW_STATUSES,
  type ArtifactAction,
  type ArtifactCategory,
  type ArtifactKind,
  type ArtifactReviewStatus,
} from "../code-generation.types.js";

const projectGeneratedArtifactSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    projectId: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    userStoryId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectUserStory",
      required: true,
      index: true,
    },
    technicalDesignId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectTechnicalDesign",
      required: true,
      index: true,
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectCodeGenerationJob",
      required: true,
      index: true,
    },
    storyId: { type: String, required: true, trim: true },
    category: { type: String, enum: ARTIFACT_CATEGORIES, required: true },
    kind: { type: String, enum: ARTIFACT_KINDS, required: true },
    apiName: { type: String, required: true, maxlength: 255 },
    parentObjectApiName: { type: String, maxlength: 255 },
    fileName: { type: String, required: true, maxlength: 255 },
    packagePath: { type: String, required: true, maxlength: 512 },
    language: {
      type: String,
      enum: ["apex", "javascript", "html", "css", "xml"],
      required: true,
    },
    content: { type: String, required: true, maxlength: 500_000 },
    originalContent: { type: String, maxlength: 500_000 },
    action: { type: String, enum: ARTIFACT_ACTIONS, required: true },
    status: {
      type: String,
      enum: ARTIFACT_REVIEW_STATUSES,
      default: "draft",
      index: true,
    },
    version: { type: Number, required: true, min: 1, default: 1 },
    dependencies: { type: [String], default: [] },
    notes: { type: String, maxlength: 4000 },
    sourceFingerprint: { type: String, required: true },
    modelId: { type: String },
    provider: { type: String },
    reviewNote: { type: String, maxlength: 4000 },
    editedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

projectGeneratedArtifactSchema.index(
  { workspaceId: 1, projectId: 1, packagePath: 1 },
  { unique: true },
);
projectGeneratedArtifactSchema.index({ workspaceId: 1, projectId: 1, technicalDesignId: 1 });
projectGeneratedArtifactSchema.index({ workspaceId: 1, projectId: 1, status: 1, updatedAt: -1 });

export type ProjectGeneratedArtifactDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  userStoryId: Types.ObjectId;
  technicalDesignId: Types.ObjectId;
  jobId: Types.ObjectId;
  storyId: string;
  category: ArtifactCategory;
  kind: ArtifactKind;
  apiName: string;
  parentObjectApiName?: string;
  fileName: string;
  packagePath: string;
  language: "apex" | "javascript" | "html" | "css" | "xml";
  content: string;
  originalContent?: string;
  action: ArtifactAction;
  status: ArtifactReviewStatus;
  version: number;
  dependencies: string[];
  notes?: string;
  sourceFingerprint: string;
  modelId?: string;
  provider?: string;
  reviewNote?: string;
  editedAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectGeneratedArtifact: Model<ProjectGeneratedArtifactDocument> =
  mongoose.models.ProjectGeneratedArtifact ??
  mongoose.model<ProjectGeneratedArtifactDocument>(
    "ProjectGeneratedArtifact",
    projectGeneratedArtifactSchema,
  );
