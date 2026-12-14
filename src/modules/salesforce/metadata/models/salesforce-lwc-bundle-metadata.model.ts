import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceLwcBundleMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceId: string;
  developerName: string;
  masterLabel: string;
  namespacePrefix?: string;
  apiVersion: number;
  isExposed: boolean;
  lastModifiedDate?: Date;
  resourceCount: number;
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
    salesforceId: { type: String, required: true, maxlength: 32 },
    developerName: { type: String, required: true, maxlength: 255, index: true },
    masterLabel: { type: String, required: true, maxlength: 255 },
    namespacePrefix: { type: String, maxlength: 64 },
    apiVersion: { type: Number, required: true },
    isExposed: { type: Boolean, required: true, default: false },
    lastModifiedDate: { type: Date },
    resourceCount: { type: Number, required: true, min: 0, default: 0 },
  },
  { timestamps: true },
);

schema.index({ workspaceId: 1, snapshotId: 1, developerName: 1 });

export const SalesforceLwcBundleMetadata: Model<SalesforceLwcBundleMetadataDocument> =
  mongoose.models.SalesforceLwcBundleMetadata ??
  mongoose.model<SalesforceLwcBundleMetadataDocument>(
    "SalesforceLwcBundleMetadata",
    schema,
  );