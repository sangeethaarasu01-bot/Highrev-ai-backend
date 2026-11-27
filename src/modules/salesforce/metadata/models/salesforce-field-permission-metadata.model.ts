import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { SecurityParentKind } from "./salesforce-object-permission-metadata.model.js";

export type SalesforceFieldPermissionMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceFieldPermissionId: string;
  parentKind: SecurityParentKind;
  parentSalesforcePermissionSetId: string;
  profileMetadataId?: Types.ObjectId;
  permissionSetMetadataId?: Types.ObjectId;
  objectApiName: string;
  fieldApiName: string;
  readable: boolean;
  editable: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceFieldPermissionMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
    },
    extractionJobId: { type: Schema.Types.ObjectId, ref: "MetadataExtractionJob", required: true },
    snapshotId: { type: Schema.Types.ObjectId, ref: "SalesforceMetadataSnapshot", required: true, index: true },
    salesforceFieldPermissionId: { type: String, required: true, maxlength: 32 },
    parentKind: { type: String, enum: ["profile", "permission_set"], required: true, index: true },
    parentSalesforcePermissionSetId: { type: String, required: true, maxlength: 32, index: true },
    profileMetadataId: { type: Schema.Types.ObjectId, ref: "SalesforceProfileMetadata", index: true },
    permissionSetMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforcePermissionSetMetadata",
      index: true,
    },
    objectApiName: { type: String, required: true, maxlength: 255, index: true },
    fieldApiName: { type: String, required: true, maxlength: 255, index: true },
    readable: { type: Boolean, required: true },
    editable: { type: Boolean, required: true },
  },
  { timestamps: true },
);

salesforceFieldPermissionMetadataSchema.index(
  { snapshotId: 1, salesforceFieldPermissionId: 1 },
  { unique: true },
);

export const SalesforceFieldPermissionMetadata: Model<SalesforceFieldPermissionMetadataDocument> =
  mongoose.models.SalesforceFieldPermissionMetadata ??
  mongoose.model<SalesforceFieldPermissionMetadataDocument>(
    "SalesforceFieldPermissionMetadata",
    salesforceFieldPermissionMetadataSchema,
  );