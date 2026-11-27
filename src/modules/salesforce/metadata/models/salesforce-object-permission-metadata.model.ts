import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SecurityParentKind = "profile" | "permission_set";

export type SalesforceObjectPermissionMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceObjectPermissionId: string;
  parentKind: SecurityParentKind;
  parentSalesforcePermissionSetId: string;
  profileMetadataId?: Types.ObjectId;
  permissionSetMetadataId?: Types.ObjectId;
  objectApiName: string;
  canRead: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canViewAllRecords: boolean;
  canModifyAllRecords: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceObjectPermissionMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
    },
    extractionJobId: { type: Schema.Types.ObjectId, ref: "MetadataExtractionJob", required: true },
    snapshotId: { type: Schema.Types.ObjectId, ref: "SalesforceMetadataSnapshot", required: true, index: true },
    salesforceObjectPermissionId: { type: String, required: true, maxlength: 32 },
    parentKind: { type: String, enum: ["profile", "permission_set"], required: true, index: true },
    parentSalesforcePermissionSetId: { type: String, required: true, maxlength: 32, index: true },
    profileMetadataId: { type: Schema.Types.ObjectId, ref: "SalesforceProfileMetadata", index: true },
    permissionSetMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforcePermissionSetMetadata",
      index: true,
    },
    objectApiName: { type: String, required: true, maxlength: 255, index: true },
    canRead: { type: Boolean, required: true },
    canCreate: { type: Boolean, required: true },
    canEdit: { type: Boolean, required: true },
    canDelete: { type: Boolean, required: true },
    canViewAllRecords: { type: Boolean, required: true },
    canModifyAllRecords: { type: Boolean, required: true },
  },
  { timestamps: true },
);

salesforceObjectPermissionMetadataSchema.index(
  { snapshotId: 1, salesforceObjectPermissionId: 1 },
  { unique: true },
);
salesforceObjectPermissionMetadataSchema.index({
  snapshotId: 1,
  objectApiName: 1,
  parentKind: 1,
});

export const SalesforceObjectPermissionMetadata: Model<SalesforceObjectPermissionMetadataDocument> =
  mongoose.models.SalesforceObjectPermissionMetadata ??
  mongoose.model<SalesforceObjectPermissionMetadataDocument>(
    "SalesforceObjectPermissionMetadata",
    salesforceObjectPermissionMetadataSchema,
  );