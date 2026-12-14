import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceFlowConnectionMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  flowMetadataId: Types.ObjectId;
  flowVersionMetadataId: Types.ObjectId;
  salesforceFlowId: string;
  sourceDeveloperName: string;
  targetDeveloperName: string;
  connectorType: string;
  outcomeName?: string;
  isDefaultPath?: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceFlowConnectionMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
    },
    extractionJobId: {
      type: Schema.Types.ObjectId,
      ref: "MetadataExtractionJob",
      required: true,
    },
    snapshotId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceMetadataSnapshot",
      required: true,
      index: true,
    },
    flowMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceFlowMetadata",
      required: true,
      index: true,
    },
    flowVersionMetadataId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceFlowVersionMetadata",
      required: true,
      index: true,
    },
    salesforceFlowId: { type: String, required: true, maxlength: 255 },
    sourceDeveloperName: { type: String, required: true, maxlength: 255 },
    targetDeveloperName: { type: String, required: true, maxlength: 255 },
    connectorType: { type: String, required: true, maxlength: 64 },
    outcomeName: { type: String, maxlength: 255 },
    isDefaultPath: { type: Boolean },
  },
  { timestamps: true },
);

salesforceFlowConnectionMetadataSchema.index(
  {
    snapshotId: 1,
    flowVersionMetadataId: 1,
    sourceDeveloperName: 1,
    targetDeveloperName: 1,
    connectorType: 1,
    outcomeName: 1,
  },
  { unique: true },
);

export const SalesforceFlowConnectionMetadata: Model<SalesforceFlowConnectionMetadataDocument> =
  mongoose.models.SalesforceFlowConnectionMetadata ??
  mongoose.model<SalesforceFlowConnectionMetadataDocument>(
    "SalesforceFlowConnectionMetadata",
    salesforceFlowConnectionMetadataSchema,
  );