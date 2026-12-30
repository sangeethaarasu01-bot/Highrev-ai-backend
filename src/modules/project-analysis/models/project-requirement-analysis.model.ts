import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  PROJECT_JOB_STATUSES,
  type ProjectJobStatus,
  type RequirementAnalysisResult,
} from "../project-analysis.types.js";

const requirementItemSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    source: { type: String },
  },
  { _id: false },
);

const salesforceObjectHintSchema = new Schema(
  {
    objectApiName: { type: String, required: true },
    fields: { type: [String], default: [] },
    notes: { type: String },
  },
  { _id: false },
);

const projectRequirementAnalysisSchema = new Schema(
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
    modelId: { type: String },
    provider: { type: String },
    chunkCount: { type: Number, default: 1 },
    result: {
      businessRequirements: { type: [requirementItemSchema], default: [] },
      functionalRequirements: { type: [requirementItemSchema], default: [] },
      nonFunctionalRequirements: { type: [requirementItemSchema], default: [] },
      businessRules: { type: [requirementItemSchema], default: [] },
      userRoles: { type: [String], default: [] },
      salesforceObjects: { type: [salesforceObjectHintSchema], default: [] },
      integrations: { type: [requirementItemSchema], default: [] },
      technicalConstraints: { type: [requirementItemSchema], default: [] },
      missingInformation: { type: [String], default: [] },
      clarificationQuestions: { type: [String], default: [] },
      assumptions: { type: [String], default: [] },
    },
    errorMessage: { type: String },
    errorCode: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

projectRequirementAnalysisSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });
projectRequirementAnalysisSchema.index({
  workspaceId: 1,
  projectId: 1,
  sourceFingerprint: 1,
  status: 1,
});

export type ProjectRequirementAnalysisDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: ProjectJobStatus;
  sourceFingerprint: string;
  salesforceConnectionId?: Types.ObjectId;
  modelId?: string;
  provider?: string;
  chunkCount: number;
  result: RequirementAnalysisResult;
  errorMessage?: string;
  errorCode?: string;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectRequirementAnalysis: Model<ProjectRequirementAnalysisDocument> =
  mongoose.models.ProjectRequirementAnalysis ??
  mongoose.model<ProjectRequirementAnalysisDocument>(
    "ProjectRequirementAnalysis",
    projectRequirementAnalysisSchema,
  );
