import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  ARTIFACT_ACTIONS,
  ARTIFACT_REVIEW_STATUSES,
  type ArtifactAction,
  type ArtifactReviewStatus,
} from "../code-generation.types.js";

const projectGeneratedArtifactVersionSchema = new Schema(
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
    },
    artifactId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectGeneratedArtifact",
      required: true,
      index: true,
    },
    technicalDesignId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectTechnicalDesign",
      required: true,
    },
    version: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ARTIFACT_REVIEW_STATUSES, required: true },
    action: { type: String, enum: ARTIFACT_ACTIONS, required: true },
    packagePath: { type: String, required: true, maxlength: 512 },
    content: { type: String, required: true, maxlength: 500_000 },
    originalContent: { type: String, maxlength: 500_000 },
    sourceFingerprint: { type: String, required: true },
    modelId: { type: String },
    provider: { type: String },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectCodeGenerationJob",
      required: true,
    },
    archivedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true },
);

projectGeneratedArtifactVersionSchema.index(
  { workspaceId: 1, artifactId: 1, version: 1 },
  { unique: true },
);

export type ProjectGeneratedArtifactVersionDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  artifactId: Types.ObjectId;
  technicalDesignId: Types.ObjectId;
  version: number;
  status: ArtifactReviewStatus;
  action: ArtifactAction;
  packagePath: string;
  content: string;
  originalContent?: string;
  sourceFingerprint: string;
  modelId?: string;
  provider?: string;
  jobId: Types.ObjectId;
  archivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectGeneratedArtifactVersion: Model<ProjectGeneratedArtifactVersionDocument> =
  mongoose.models.ProjectGeneratedArtifactVersion ??
  mongoose.model<ProjectGeneratedArtifactVersionDocument>(
    "ProjectGeneratedArtifactVersion",
    projectGeneratedArtifactVersionSchema,
  );
