import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  CODE_GENERATION_STATUSES,
  type CodeGenerationStatus,
} from "../code-generation.types.js";

const projectCodeGenerationJobSchema = new Schema(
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
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: {
      type: String,
      enum: CODE_GENERATION_STATUSES,
      default: "pending",
      index: true,
    },
    sourceFingerprint: { type: String, required: true, index: true },
    salesforceConnectionId: { type: Schema.Types.ObjectId, ref: "SalesforceConnection" },
    technicalDesignIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "ProjectTechnicalDesign" }],
      default: [],
    },
    forceRegenerate: { type: Boolean, default: false },
    modelId: { type: String },
    provider: { type: String },
    artifactCount: { type: Number, default: 0 },
    errorMessage: { type: String },
    errorCode: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

projectCodeGenerationJobSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });
projectCodeGenerationJobSchema.index({
  workspaceId: 1,
  projectId: 1,
  sourceFingerprint: 1,
  status: 1,
});

export type ProjectCodeGenerationJobDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: CodeGenerationStatus;
  sourceFingerprint: string;
  salesforceConnectionId?: Types.ObjectId;
  technicalDesignIds: Types.ObjectId[];
  forceRegenerate: boolean;
  modelId?: string;
  provider?: string;
  artifactCount: number;
  errorMessage?: string;
  errorCode?: string;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectCodeGenerationJob: Model<ProjectCodeGenerationJobDocument> =
  mongoose.models.ProjectCodeGenerationJob ??
  mongoose.model<ProjectCodeGenerationJobDocument>(
    "ProjectCodeGenerationJob",
    projectCodeGenerationJobSchema,
  );
