import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { SecurityParentKind } from "./salesforce-object-permission-metadata.model.js";

export type SalesforceSystemPermissionMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  parentKind: SecurityParentKind;
  parentSalesforcePermissionSetId: string;
  profileMetadataId?: Types.ObjectId;
  permissionSetMetadataId?: Types.ObjectId;
  permissionApiName: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceSystemPermissionMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
    },
    extractionJobId: { type: Schema.Types.ObjectId, ref: "MetadataExtractionJob", required: true },
    snapshotId: { type: Schema.Types.ObjectId, ref: "SalesforceMetadataSnapshot", required: true, index: true },
    parentKind: { type: String, enum: ["profile", "permission_set"], required: true, index: true },
    parentSalesforcePermissionSetId: { type: String, required: true, maxlength: 32, index: true },
    profileMetadataId: { type: Schema.Types.ObjectId, ref: "SalesforceProfileMetadata", index: true },
    permissionSetMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforcePermissionSetMetadata",
      index: true,
    },
    permissionApiName: { type: String, required: true, maxlength: 128, index: true },
    enabled: { type: Boolean, required: true, index: true },
  },
  { timestamps: true },
);

salesforceSystemPermissionMetadataSchema.index(
  {
    snapshotId: 1,
    parentSalesforcePermissionSetId: 1,
    permissionApiName: 1,
  },
  { unique: true },
);

export const SalesforceSystemPermissionMetadata: Model<SalesforceSystemPermissionMetadataDocument> =
  mongoose.models.SalesforceSystemPermissionMetadata ??
  mongoose.model<SalesforceSystemPermissionMetadataDocument>(
    "SalesforceSystemPermissionMetadata",
    salesforceSystemPermissionMetadataSchema,
  );