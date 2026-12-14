import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforcePageLayoutMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  objectApiName: string;
  apiName: string;
  fullName: string;
  layoutType?: string;
  metadataXmlPreview?: string;
  extractionStatus: "success" | "failed";
  extractionError?: string;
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
    extractionJobId: { type: Schema.Types.ObjectId, ref: "MetadataExtractionJob", required: true },
    snapshotId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceMetadataSnapshot",
      required: true,
      index: true,
    },
    objectApiName: { type: String, required: true, maxlength: 255, index: true },
    apiName: { type: String, required: true, maxlength: 255, index: true },
    fullName: { type: String, required: true, maxlength: 512 },
    layoutType: { type: String, maxlength: 64 },
    metadataXmlPreview: { type: String, maxlength: 16384 },
    extractionStatus: { type: String, enum: ["success", "failed"], required: true },
    extractionError: { type: String, maxlength: 2000 },
  },
  { timestamps: true },
);

schema.index({ snapshotId: 1, fullName: 1 }, { unique: true });

export const SalesforcePageLayoutMetadata: Model<SalesforcePageLayoutMetadataDocument> =
  mongoose.models.SalesforcePageLayoutMetadata ??
  mongoose.model<SalesforcePageLayoutMetadataDocument>(
    "SalesforcePageLayoutMetadata",
    schema,
  );