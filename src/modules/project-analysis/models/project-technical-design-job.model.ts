import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { PROJECT_JOB_STATUSES, type ProjectJobStatus } from "../project-analysis.types.js";

const projectTechnicalDesignJobSchema = new Schema(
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
    salesforceConnectionId: { type: Schema.Types.ObjectId, ref: "SalesforceConnection" },
    userStoryIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "ProjectUserStory" }],
      default: [],
    },
    forceRegenerate: { type: Boolean, default: false },
    modelId: { type: String },
    provider: { type: String },
    designCount: { type: Number, default: 0 },
    errorMessage: { type: String },
    errorCode: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

projectTechnicalDesignJobSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });
projectTechnicalDesignJobSchema.index({
  workspaceId: 1,
  projectId: 1,
  sourceFingerprint: 1,
  status: 1,
});

export type ProjectTechnicalDesignJobDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: ProjectJobStatus;
  sourceFingerprint: string;
  salesforceConnectionId?: Types.ObjectId;
  userStoryIds: Types.ObjectId[];
  forceRegenerate: boolean;
  modelId?: string;
  provider?: string;
  designCount: number;
  errorMessage?: string;
  errorCode?: string;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectTechnicalDesignJob: Model<ProjectTechnicalDesignJobDocument> =
  mongoose.models.ProjectTechnicalDesignJob ??
  mongoose.model<ProjectTechnicalDesignJobDocument>(
    "ProjectTechnicalDesignJob",
    projectTechnicalDesignJobSchema,
  );
