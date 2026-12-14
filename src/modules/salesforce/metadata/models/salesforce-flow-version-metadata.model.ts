import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceFlowVersionMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  flowMetadataId: Types.ObjectId;
  salesforceFlowId: string;
  salesforceFlowDefinitionId: string;
  versionNumber: number;
  status: string;
  processType: string;
  description?: string;
  runMode?: string;
  triggerObject?: string;
  triggerType?: string;
  triggerEvents: string[];
  entryCondition?: string;
  executionOrder?: number;
  scheduledPaths: string[];
  apiVersion?: number;
  createdDate?: Date;
  lastModifiedDate?: Date;
  lastModifiedById?: string;
  metadataFormat: "json" | "xml";
  metadataLength: number;
  metadataAvailable: boolean;
  metadataHash?: string;
  metadataStorageReference?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceFlowVersionMetadataSchema = new Schema(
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
    flowMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceFlowMetadata",
      required: true,
      index: true,
    },
    salesforceFlowId: { type: String, required: true, maxlength: 255 },
    salesforceFlowDefinitionId: { type: String, required: true, maxlength: 64 },
    versionNumber: { type: Number, required: true, min: 1 },
    status: { type: String, required: true, maxlength: 64, index: true },
    processType: { type: String, required: true, maxlength: 64 },
    description: { type: String, maxlength: 4000 },
    runMode: { type: String, maxlength: 64 },
    triggerObject: { type: String, maxlength: 255 },
    triggerType: { type: String, maxlength: 128 },
    triggerEvents: { type: [String], default: [] },
    entryCondition: { type: String, maxlength: 512 },
    executionOrder: { type: Number },
    scheduledPaths: { type: [String], default: [] },
    apiVersion: { type: Number },
    createdDate: { type: Date },
    lastModifiedDate: { type: Date },
    lastModifiedById: { type: String, maxlength: 32 },
    metadataFormat: { type: String, enum: ["json", "xml"], required: true },
    metadataLength: { type: Number, required: true, min: 0, default: 0 },
    metadataAvailable: { type: Boolean, required: true, default: false },
    metadataHash: { type: String, maxlength: 64 },
    metadataStorageReference: { type: String, maxlength: 128, select: false },
  },
  { timestamps: true },
);

salesforceFlowVersionMetadataSchema.index(
  { snapshotId: 1, salesforceFlowId: 1 },
  { unique: true },
);
salesforceFlowVersionMetadataSchema.index({
  flowMetadataId: 1,
  versionNumber: -1,
});

export const SalesforceFlowVersionMetadata: Model<SalesforceFlowVersionMetadataDocument> =
  mongoose.models.SalesforceFlowVersionMetadata ??
  mongoose.model<SalesforceFlowVersionMetadataDocument>(
    "SalesforceFlowVersionMetadata",
    salesforceFlowVersionMetadataSchema,
  );