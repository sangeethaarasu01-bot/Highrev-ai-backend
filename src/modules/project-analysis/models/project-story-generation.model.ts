import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { PROJECT_JOB_STATUSES, type ProjectJobStatus } from "../project-analysis.types.js";

const projectStoryGenerationSchema = new Schema(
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
    analysisJobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectRequirementAnalysis",
      required: true,
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: PROJECT_JOB_STATUSES,
      default: "pending",
      index: true,
    },
    sourceFingerprint: { type: String, required: true, index: true },
    modelId: { type: String },
    provider: { type: String },
    storyCount: { type: Number, default: 0 },
    errorMessage: { type: String },
    errorCode: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

projectStoryGenerationSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });
projectStoryGenerationSchema.index({
  workspaceId: 1,
  projectId: 1,
  analysisJobId: 1,
  sourceFingerprint: 1,
});

export type ProjectStoryGenerationDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  analysisJobId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: ProjectJobStatus;
  sourceFingerprint: string;
  modelId?: string;
  provider?: string;
  storyCount: number;
  errorMessage?: string;
  errorCode?: string;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectStoryGeneration: Model<ProjectStoryGenerationDocument> =
  mongoose.models.ProjectStoryGeneration ??
  mongoose.model<ProjectStoryGenerationDocument>(
    "ProjectStoryGeneration",
    projectStoryGenerationSchema,
  );
