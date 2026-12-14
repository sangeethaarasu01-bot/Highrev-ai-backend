import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceFlowElementMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  flowMetadataId: Types.ObjectId;
  flowVersionMetadataId: Types.ObjectId;
  salesforceFlowId: string;
  developerName: string;
  label?: string;
  elementType: string;
  attributes?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceFlowElementMetadataSchema = new Schema(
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
    developerName: { type: String, required: true, maxlength: 255 },
    label: { type: String, maxlength: 255 },
    elementType: { type: String, required: true, maxlength: 64, index: true },
    attributes: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
);

salesforceFlowElementMetadataSchema.index(
  {
    snapshotId: 1,
    flowVersionMetadataId: 1,
    developerName: 1,
    elementType: 1,
  },
  { unique: true },
);

export const SalesforceFlowElementMetadata: Model<SalesforceFlowElementMetadataDocument> =
  mongoose.models.SalesforceFlowElementMetadata ??
  mongoose.model<SalesforceFlowElementMetadataDocument>(
    "SalesforceFlowElementMetadata",
    salesforceFlowElementMetadataSchema,
  );