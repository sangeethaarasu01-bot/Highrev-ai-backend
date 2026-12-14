import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceProfileMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  salesforceProfileId: string;
  salesforcePermissionSetId: string;
  name: string;
  label: string;
  description?: string;
  userLicense?: string;
  loginHours?: string;
  loginIpRanges: Array<{ startAddress?: string; endAddress?: string }>;
  tabVisibilities: Array<{ tab: string; visibility: string }>;
  applicationVisibilities: Array<{ application: string; visible: boolean; default: boolean }>;
  apexClassAccesses: Array<{ apexClass: string; enabled: boolean }>;
  pageAccesses: Array<{ apexPage: string; enabled: boolean }>;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceProfileMetadataSchema = new Schema(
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
    salesforceProfileId: { type: String, required: true, maxlength: 32 },
    salesforcePermissionSetId: { type: String, required: true, maxlength: 32 },
    name: { type: String, required: true, maxlength: 255, index: true },
    label: { type: String, required: true, maxlength: 255 },
    description: { type: String, maxlength: 4000 },
    userLicense: { type: String, maxlength: 255 },
    loginHours: { type: String, maxlength: 2000 },
    loginIpRanges: {
      type: [
        {
          startAddress: { type: String, maxlength: 64 },
          endAddress: { type: String, maxlength: 64 },
        },
      ],
      default: [],
    },
    tabVisibilities: {
      type: [{ tab: { type: String, maxlength: 255 }, visibility: { type: String, maxlength: 64 } }],
      default: [],
    },
    applicationVisibilities: {
      type: [
        {
          application: { type: String, maxlength: 255 },
          visible: { type: Boolean, required: true },
          default: { type: Boolean, required: true },
        },
      ],
      default: [],
    },
    apexClassAccesses: {
      type: [{ apexClass: { type: String, maxlength: 255 }, enabled: { type: Boolean, required: true } }],
      default: [],
    },
    pageAccesses: {
      type: [{ apexPage: { type: String, maxlength: 255 }, enabled: { type: Boolean, required: true } }],
      default: [],
    },
  },
  { timestamps: true },
);

salesforceProfileMetadataSchema.index(
  { snapshotId: 1, salesforceProfileId: 1 },
  { unique: true },
);

export const SalesforceProfileMetadata: Model<SalesforceProfileMetadataDocument> =
  mongoose.models.SalesforceProfileMetadata ??
  mongoose.model<SalesforceProfileMetadataDocument>(
    "SalesforceProfileMetadata",
    salesforceProfileMetadataSchema,
  );