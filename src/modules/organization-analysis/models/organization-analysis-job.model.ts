import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type OrganizationAnalysisJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

const snapshotRefSchema = new Schema(
  {
    snapshotKind: { type: String, required: true },
    snapshotId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true },
    status: { type: String, required: true },
  },
  { _id: false },
);

const organizationAnalysisJobSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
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
      enum: ["pending", "processing", "completed", "failed"],
      default: "pending",
      index: true,
    },
    analysisStatus: {
      type: String,
      enum: ["complete", "incomplete"],
    },
    executiveSummary: { type: String },
    riskSummary: { type: String },
    completenessNotes: { type: String },
    metadataSnapshotRefs: [snapshotRefSchema],
    findingCount: { type: Number, default: 0 },
    severityCounts: {
      Critical: { type: Number, default: 0 },
      High: { type: Number, default: 0 },
      Medium: { type: Number, default: 0 },
      Low: { type: Number, default: 0 },
      Informational: { type: Number, default: 0 },
    },
    modelId: { type: String },
    errorMessage: { type: String },
    errorCode: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

organizationAnalysisJobSchema.index(
  { workspaceId: 1, salesforceConnectionId: 1, createdAt: -1 },
);

export type OrganizationAnalysisJobDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: OrganizationAnalysisJobStatus;
  analysisStatus?: "complete" | "incomplete";
  executiveSummary?: string;
  riskSummary?: string;
  completenessNotes?: string;
  metadataSnapshotRefs: Array<{
    snapshotKind: string;
    snapshotId: Types.ObjectId;
    version: number;
    status: string;
  }>;
  findingCount: number;
  severityCounts: {
    Critical: number;
    High: number;
    Medium: number;
    Low: number;
    Informational: number;
  };
  modelId?: string;
  errorMessage?: string;
  errorCode?: string;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const OrganizationAnalysisJob: Model<OrganizationAnalysisJobDocument> =
  mongoose.models.OrganizationAnalysisJob ??
  mongoose.model<OrganizationAnalysisJobDocument>(
    "OrganizationAnalysisJob",
    organizationAnalysisJobSchema,
  );