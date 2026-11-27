import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceObjectMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  apiName: string;
  label: string;
  pluralLabel?: string;
  keyPrefix?: string;
  custom: boolean;
  queryable: boolean;
  searchable: boolean;
  createable: boolean;
  updateable: boolean;
  deletable: boolean;
  retrieveable: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceObjectMetadataSchema = new Schema(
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
    extractionJobId: {
      type: Schema.Types.ObjectId,
      ref: "MetadataExtractionJob",
      required: true,
      index: true,
    },
    snapshotId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceMetadataSnapshot",
      required: true,
      index: true,
    },
    apiName: { type: String, required: true, trim: true, maxlength: 255 },
    label: { type: String, required: true, trim: true, maxlength: 255 },
    pluralLabel: { type: String, trim: true, maxlength: 255 },
    keyPrefix: { type: String, trim: true, maxlength: 8 },
    custom: { type: Boolean, required: true },
    queryable: { type: Boolean, required: true },
    searchable: { type: Boolean, required: true },
    createable: { type: Boolean, required: true },
    updateable: { type: Boolean, required: true },
    deletable: { type: Boolean, required: true },
    retrieveable: { type: Boolean, required: true },
  },
  { timestamps: true },
);

salesforceObjectMetadataSchema.index(
  { snapshotId: 1, apiName: 1 },
  { unique: true },
);
salesforceObjectMetadataSchema.index({ workspaceId: 1, snapshotId: 1, custom: 1 });

export const SalesforceObjectMetadata: Model<SalesforceObjectMetadataDocument> =
  mongoose.models.SalesforceObjectMetadata ??
  mongoose.model<SalesforceObjectMetadataDocument>(
    "SalesforceObjectMetadata",
    salesforceObjectMetadataSchema,
  );