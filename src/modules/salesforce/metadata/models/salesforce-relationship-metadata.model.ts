import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceRelationshipType =
  | "lookup"
  | "master_detail"
  | "child_relationship";

export type SalesforceRelationshipMetadataDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  sourceObject: string;
  sourceField?: string;
  targetObject: string;
  relationshipType: SalesforceRelationshipType;
  relationshipName: string;
  referenceTargets: string[];
  childObject?: string;
  childField?: string;
  cascadeDelete?: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceRelationshipMetadataSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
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
    sourceObject: { type: String, required: true, trim: true, maxlength: 255 },
    sourceField: { type: String, trim: true, maxlength: 255 },
    targetObject: { type: String, required: true, trim: true, maxlength: 255 },
    relationshipType: {
      type: String,
      enum: ["lookup", "master_detail", "child_relationship"],
      required: true,
    },
    relationshipName: { type: String, required: true, trim: true, maxlength: 255 },
    referenceTargets: { type: [String], default: [] },
    childObject: { type: String, trim: true, maxlength: 255 },
    childField: { type: String, trim: true, maxlength: 255 },
    cascadeDelete: { type: Boolean },
  },
  { timestamps: true },
);

salesforceRelationshipMetadataSchema.index(
  {
    snapshotId: 1,
    sourceObject: 1,
    relationshipName: 1,
    relationshipType: 1,
  },
  { unique: true },
);
salesforceRelationshipMetadataSchema.index({
  workspaceId: 1,
  snapshotId: 1,
  relationshipType: 1,
});

export const SalesforceRelationshipMetadata: Model<SalesforceRelationshipMetadataDocument> =
  mongoose.models.SalesforceRelationshipMetadata ??
  mongoose.model<SalesforceRelationshipMetadataDocument>(
    "SalesforceRelationshipMetadata",
    salesforceRelationshipMetadataSchema,
  );