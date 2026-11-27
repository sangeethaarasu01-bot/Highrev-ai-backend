import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type ApexTriggerEvent =
  | "before insert"
  | "before update"
  | "before delete"
  | "after insert"
  | "after update"
  | "after delete"
  | "after undelete";

export type SalesforceApexTriggerMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceId: string;
  name: string;
  relatedObject: string;
  namespacePrefix?: string;
  apiVersion: number;
  status: string;
  lastModifiedDate?: Date;
  lastModifiedById?: string;
  triggerEvents: ApexTriggerEvent[];
  sourceCodeLength: number;
  sourceCodeStorageReference?: string;
  sourceCodeHash?: string;
  sourceCodeAvailable: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceApexTriggerMetadataSchema = new Schema(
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
    salesforceId: { type: String, required: true, maxlength: 32 },
    name: { type: String, required: true, maxlength: 255, index: true },
    relatedObject: { type: String, required: true, maxlength: 255, index: true },
    namespacePrefix: { type: String, maxlength: 64 },
    apiVersion: { type: Number, required: true },
    status: { type: String, required: true, maxlength: 64 },
    lastModifiedDate: { type: Date },
    lastModifiedById: { type: String, maxlength: 32 },
    triggerEvents: {
      type: [String],
      default: [],
    },
    sourceCodeLength: { type: Number, required: true, min: 0, default: 0 },
    sourceCodeStorageReference: { type: String, maxlength: 128 },
    sourceCodeHash: { type: String, maxlength: 64 },
    sourceCodeAvailable: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

salesforceApexTriggerMetadataSchema.index(
  { snapshotId: 1, salesforceId: 1 },
  { unique: true },
);
salesforceApexTriggerMetadataSchema.index({ snapshotId: 1, relatedObject: 1 });

export const SalesforceApexTriggerMetadata: Model<SalesforceApexTriggerMetadataDocument> =
  mongoose.models.SalesforceApexTriggerMetadata ??
  mongoose.model<SalesforceApexTriggerMetadataDocument>(
    "SalesforceApexTriggerMetadata",
    salesforceApexTriggerMetadataSchema,
  );