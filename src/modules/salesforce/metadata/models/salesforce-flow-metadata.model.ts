import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceFlowMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceFlowDefinitionId: string;
  apiName: string;
  label: string;
  description?: string;
  processType: string;
  status: string;
  namespacePrefix?: string;
  activeVersionNumber?: number;
  latestVersionNumber?: number;
  salesforceActiveVersionId?: string;
  salesforceLatestVersionId?: string;
  apiVersion?: number;
  createdDate?: Date;
  lastModifiedDate?: Date;
  lastModifiedById?: string;
  triggerObject?: string;
  triggerType?: string;
  triggerEvents: string[];
  entryCondition?: string;
  executionOrder?: number;
  scheduledPaths: string[];
  runMode?: string;
  referencedObjects: string[];
  referencedFields: string[];
  invokedApexClasses: string[];
  subflowReferences: string[];
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceFlowMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
      index: true,
    },
    extractionJobId: {
      type: Schema.Types.ObjectId,
      ref: "MetadataExtractionJob",
      required: true,
    },
    snapshotId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceMetadataSnapshot",
      required: true,
      index: true,
    },
    salesforceFlowDefinitionId: { type: String, required: true, maxlength: 255 },
    apiName: { type: String, required: true, maxlength: 255, index: true },
    label: { type: String, required: true, maxlength: 255 },
    description: { type: String, maxlength: 4000 },
    processType: { type: String, required: true, maxlength: 128, index: true },
    status: { type: String, required: true, maxlength: 64, index: true },
    namespacePrefix: { type: String, maxlength: 64, index: true },
    activeVersionNumber: { type: Number, min: 1 },
    latestVersionNumber: { type: Number, min: 1 },
    salesforceActiveVersionId: { type: String, maxlength: 255 },
    salesforceLatestVersionId: { type: String, maxlength: 255 },
    apiVersion: { type: Number },
    createdDate: { type: Date },
    lastModifiedDate: { type: Date },
    lastModifiedById: { type: String, maxlength: 32 },
    triggerObject: { type: String, maxlength: 255 },
    triggerType: { type: String, maxlength: 128 },
    triggerEvents: { type: [String], default: [] },
    entryCondition: { type: String, maxlength: 512 },
    executionOrder: { type: Number },
    scheduledPaths: { type: [String], default: [] },
    runMode: { type: String, maxlength: 64 },
    referencedObjects: { type: [String], default: [] },
    referencedFields: { type: [String], default: [] },
    invokedApexClasses: { type: [String], default: [] },
    subflowReferences: { type: [String], default: [] },
  },
  { timestamps: true },
);

salesforceFlowMetadataSchema.index(
  { snapshotId: 1, salesforceFlowDefinitionId: 1 },
  { unique: true },
);
salesforceFlowMetadataSchema.index({ snapshotId: 1, apiName: 1 });
salesforceFlowMetadataSchema.index({ snapshotId: 1, processType: 1, status: 1 });

export const SalesforceFlowMetadata: Model<SalesforceFlowMetadataDocument> =
  mongoose.models.SalesforceFlowMetadata ??
  mongoose.model<SalesforceFlowMetadataDocument>(
    "SalesforceFlowMetadata",
    salesforceFlowMetadataSchema,
  );