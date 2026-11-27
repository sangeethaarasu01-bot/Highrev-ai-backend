import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforcePermissionSetGroupMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforcePermissionSetGroupId: string;
  developerName: string;
  label: string;
  description?: string;
  namespacePrefix?: string;
  status?: string;
  includedPermissionSetApiNames: string[];
  mutingPermissionSetApiName?: string;
  mutingPermissionSetSalesforceId?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforcePermissionSetGroupMetadataSchema = new Schema(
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
    salesforcePermissionSetGroupId: { type: String, required: true, maxlength: 32 },
    developerName: { type: String, required: true, maxlength: 255, index: true },
    label: { type: String, required: true, maxlength: 255 },
    description: { type: String, maxlength: 4000 },
    namespacePrefix: { type: String, maxlength: 64 },
    status: { type: String, maxlength: 64, index: true },
    includedPermissionSetApiNames: { type: [String], default: [] },
    mutingPermissionSetApiName: { type: String, maxlength: 255 },
    mutingPermissionSetSalesforceId: { type: String, maxlength: 32 },
  },
  { timestamps: true },
);

salesforcePermissionSetGroupMetadataSchema.index(
  { snapshotId: 1, salesforcePermissionSetGroupId: 1 },
  { unique: true },
);

export const SalesforcePermissionSetGroupMetadata: Model<SalesforcePermissionSetGroupMetadataDocument> =
  mongoose.models.SalesforcePermissionSetGroupMetadata ??
  mongoose.model<SalesforcePermissionSetGroupMetadataDocument>(
    "SalesforcePermissionSetGroupMetadata",
    salesforcePermissionSetGroupMetadataSchema,
  );