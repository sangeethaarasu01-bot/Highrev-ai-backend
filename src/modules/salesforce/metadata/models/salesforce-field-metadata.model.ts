import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceFieldMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  objectApiName: string;
  apiName: string;
  label: string;
  dataType: string;
  length?: number;
  precision?: number;
  scale?: number;
  required: boolean;
  nullable: boolean;
  unique: boolean;
  externalId: boolean;
  indexed: boolean;
  defaultValue?: string;
  picklistValues: string[];
  referenceTargets: string[];
  relationshipName?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceFieldMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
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
    objectApiName: { type: String, required: true, trim: true, maxlength: 255 },
    apiName: { type: String, required: true, trim: true, maxlength: 255 },
    label: { type: String, required: true, trim: true, maxlength: 255 },
    dataType: { type: String, required: true, trim: true, maxlength: 64 },
    length: { type: Number, min: 0 },
    precision: { type: Number, min: 0 },
    scale: { type: Number, min: 0 },
    required: { type: Boolean, required: true },
    nullable: { type: Boolean, required: true },
    unique: { type: Boolean, required: true },
    externalId: { type: Boolean, required: true },
    indexed: { type: Boolean, required: true, default: false },
    defaultValue: { type: String, maxlength: 512 },
    picklistValues: { type: [String], default: [] },
    referenceTargets: { type: [String], default: [] },
    relationshipName: { type: String, trim: true, maxlength: 255 },
  },
  { timestamps: true },
);

salesforceFieldMetadataSchema.index(
  { snapshotId: 1, objectApiName: 1, apiName: 1 },
  { unique: true },
);
salesforceFieldMetadataSchema.index({ workspaceId: 1, snapshotId: 1, objectApiName: 1 });

export const SalesforceFieldMetadata: Model<SalesforceFieldMetadataDocument> =
  mongoose.models.SalesforceFieldMetadata ??
  mongoose.model<SalesforceFieldMetadataDocument>(
    "SalesforceFieldMetadata",
    salesforceFieldMetadataSchema,
  );