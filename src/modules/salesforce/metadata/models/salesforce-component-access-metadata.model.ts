import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { SecurityParentKind } from "./salesforce-object-permission-metadata.model.js";

export type ComponentAccessType =
  | "apex_class"
  | "visualforce_page"
  | "lightning_component"
  | "other";

export type SalesforceComponentAccessMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceSetupEntityAccessId: string;
  parentKind: SecurityParentKind;
  parentSalesforcePermissionSetId: string;
  profileMetadataId?: Types.ObjectId;
  permissionSetMetadataId?: Types.ObjectId;
  componentType: ComponentAccessType;
  componentSalesforceId: string;
  componentApiName: string;
  namespacePrefix?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceComponentAccessMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
    },
    extractionJobId: { type: Schema.Types.ObjectId, ref: "MetadataExtractionJob", required: true },
    snapshotId: { type: Schema.Types.ObjectId, ref: "SalesforceMetadataSnapshot", required: true, index: true },
    salesforceSetupEntityAccessId: { type: String, required: true, maxlength: 32 },
    parentKind: { type: String, enum: ["profile", "permission_set"], required: true, index: true },
    parentSalesforcePermissionSetId: { type: String, required: true, maxlength: 32, index: true },
    profileMetadataId: { type: Schema.Types.ObjectId, ref: "SalesforceProfileMetadata", index: true },
    permissionSetMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforcePermissionSetMetadata",
      index: true,
    },
    componentType: {
      type: String,
      enum: ["apex_class", "visualforce_page", "lightning_component", "other"],
      required: true,
      index: true,
    },
    componentSalesforceId: { type: String, required: true, maxlength: 32 },
    componentApiName: { type: String, required: true, maxlength: 255, index: true },
    namespacePrefix: { type: String, maxlength: 64 },
  },
  { timestamps: true },
);

salesforceComponentAccessMetadataSchema.index(
  { snapshotId: 1, salesforceSetupEntityAccessId: 1 },
  { unique: true },
);

export const SalesforceComponentAccessMetadata: Model<SalesforceComponentAccessMetadataDocument> =
  mongoose.models.SalesforceComponentAccessMetadata ??
  mongoose.model<SalesforceComponentAccessMetadataDocument>(
    "SalesforceComponentAccessMetadata",
    salesforceComponentAccessMetadataSchema,
  );