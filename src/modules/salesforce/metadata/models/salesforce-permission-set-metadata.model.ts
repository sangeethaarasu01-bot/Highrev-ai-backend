import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforcePermissionSetMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforcePermissionSetId: string;
  apiName: string;
  label: string;
  description?: string;
  namespacePrefix?: string;
  userLicense?: string;
  permissionSetType?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforcePermissionSetMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
      index: true,
    },
    extractionJobId: { type: Schema.Types.ObjectId, ref: "MetadataExtractionJob", required: true },
    snapshotId: { type: Schema.Types.ObjectId, ref: "SalesforceMetadataSnapshot", required: true, index: true },
    salesforcePermissionSetId: { type: String, required: true, maxlength: 32 },
    apiName: { type: String, required: true, maxlength: 255, index: true },
    label: { type: String, required: true, maxlength: 255 },
    description: { type: String, maxlength: 4000 },
    namespacePrefix: { type: String, maxlength: 64, index: true },
    userLicense: { type: String, maxlength: 255 },
    permissionSetType: { type: String, maxlength: 64, index: true },
  },
  { timestamps: true },
);

salesforcePermissionSetMetadataSchema.index(
  { snapshotId: 1, salesforcePermissionSetId: 1 },
  { unique: true },
);

export const SalesforcePermissionSetMetadata: Model<SalesforcePermissionSetMetadataDocument> =
  mongoose.models.SalesforcePermissionSetMetadata ??
  mongoose.model<SalesforcePermissionSetMetadataDocument>(
    "SalesforcePermissionSetMetadata",
    salesforcePermissionSetMetadataSchema,
  );