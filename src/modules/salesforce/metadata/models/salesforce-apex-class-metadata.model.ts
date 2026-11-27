import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceApexClassMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceId: string;
  name: string;
  namespacePrefix?: string;
  apiVersion: number;
  status: string;
  lastModifiedDate?: Date;
  lastModifiedById?: string;
  sourceCodeLength: number;
  sourceCodeStorageReference?: string;
  sourceCodeHash?: string;
  sourceCodeAvailable: boolean;
  isValid?: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceApexClassMetadataSchema = new Schema(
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
    namespacePrefix: { type: String, maxlength: 64 },
    apiVersion: { type: Number, required: true },
    status: { type: String, required: true, maxlength: 64 },
    lastModifiedDate: { type: Date },
    lastModifiedById: { type: String, maxlength: 32 },
    sourceCodeLength: { type: Number, required: true, min: 0, default: 0 },
    sourceCodeStorageReference: { type: String, maxlength: 128 },
    sourceCodeHash: { type: String, maxlength: 64 },
    sourceCodeAvailable: { type: Boolean, required: true, default: false },
    isValid: { type: Boolean },
  },
  { timestamps: true },
);

salesforceApexClassMetadataSchema.index(
  { snapshotId: 1, salesforceId: 1 },
  { unique: true },
);
salesforceApexClassMetadataSchema.index({ snapshotId: 1, name: 1 });
salesforceApexClassMetadataSchema.index({ snapshotId: 1, namespacePrefix: 1 });

export const SalesforceApexClassMetadata: Model<SalesforceApexClassMetadataDocument> =
  mongoose.models.SalesforceApexClassMetadata ??
  mongoose.model<SalesforceApexClassMetadataDocument>(
    "SalesforceApexClassMetadata",
    salesforceApexClassMetadataSchema,
  );