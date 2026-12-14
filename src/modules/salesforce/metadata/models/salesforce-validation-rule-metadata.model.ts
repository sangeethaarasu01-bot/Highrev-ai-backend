import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceValidationRuleMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  objectApiName: string;
  apiName: string;
  fullName: string;
  active: boolean;
  description?: string;
  errorMessage?: string;
  errorDisplayField?: string;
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
    active: { type: Boolean, required: true, default: true },
    description: { type: String, maxlength: 4000 },
    errorMessage: { type: String, maxlength: 2000 },
    errorDisplayField: { type: String, maxlength: 255 },
    metadataXmlPreview: { type: String, maxlength: 16384 },
    extractionStatus: { type: String, enum: ["success", "failed"], required: true },
    extractionError: { type: String, maxlength: 2000 },
  },
  { timestamps: true },
);

schema.index({ snapshotId: 1, fullName: 1 }, { unique: true });

export const SalesforceValidationRuleMetadata: Model<SalesforceValidationRuleMetadataDocument> =
  mongoose.models.SalesforceValidationRuleMetadata ??
  mongoose.model<SalesforceValidationRuleMetadataDocument>(
    "SalesforceValidationRuleMetadata",
    schema,
  );