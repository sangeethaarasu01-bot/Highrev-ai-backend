import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceLwcResourceMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  bundleSalesforceId: string;
  salesforceId: string;
  filePath: string;
  format: string;
  sourcePreview?: string;
  sourceLength: number;
  sourceTruncated: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const schema = new Schema(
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
    bundleSalesforceId: { type: String, required: true, maxlength: 32, index: true },
    salesforceId: { type: String, required: true, maxlength: 32 },
    filePath: { type: String, required: true, maxlength: 512 },
    format: { type: String, required: true, maxlength: 64 },
    sourcePreview: { type: String, maxlength: 32768 },
    sourceLength: { type: Number, required: true, min: 0, default: 0 },
    sourceTruncated: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

schema.index({ workspaceId: 1, snapshotId: 1, bundleSalesforceId: 1, filePath: 1 });

export const SalesforceLwcResourceMetadata: Model<SalesforceLwcResourceMetadataDocument> =
  mongoose.models.SalesforceLwcResourceMetadata ??
  mongoose.model<SalesforceLwcResourceMetadataDocument>(
    "SalesforceLwcResourceMetadata",
    schema,
  );