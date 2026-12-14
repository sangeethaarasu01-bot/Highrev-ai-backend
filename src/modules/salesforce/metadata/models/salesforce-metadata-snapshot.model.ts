import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { ExtractionCoverage } from "../extraction-coverage.types.js";

export type SalesforceMetadataSnapshotStatus =
  | "processing"
  | "completed"
  | "failed_partial"
  | "failed";

export type SalesforceMetadataSnapshotKind =
  | "object_metadata"
  | "apex_metadata"
  | "flow_metadata"
  | "security_metadata"
  | "lwc_metadata";

export type SalesforceMetadataSnapshotDocument = HydratedDocument<{
  snapshotKind: SalesforceMetadataSnapshotKind;
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  extractionJobId: Types.ObjectId;
  version: number;
  status: SalesforceMetadataSnapshotStatus;
  salesforceApiVersion: string;
  objectCount: number;
  fieldCount: number;
  relationshipCount: number;
  validationRuleCount: number;
  recordTypeCount: number;
  pageLayoutCount: number;
  apexClassCount: number;
  apexTriggerCount: number;
  flowCount: number;
  flowVersionCount: number;
  flowElementCount: number;
  flowConnectionCount: number;
  profileCount: number;
  permissionSetCount: number;
  permissionSetGroupCount: number;
  grantedObjectPermissionCount: number;
  grantedFieldPermissionCount: number;
  systemPermissionCount: number;
  componentAccessCount: number;
  lwcBundleCount: number;
  lwcResourceCount: number;
  failedComponentCount: number;
  extractionCoverage?: ExtractionCoverage;
  startedAt: Date;
  completedAt?: Date;
  errorSummary?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceMetadataSnapshotSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
      index: true,
    },
    extractionJobId: {
      type: Schema.Types.ObjectId,
      ref: "MetadataExtractionJob",
      required: true,
      unique: true,
    },
    version: { type: Number, required: true, min: 1 },
    snapshotKind: {
      type: String,
      enum: [
        "object_metadata",
        "apex_metadata",
        "flow_metadata",
        "security_metadata",
        "lwc_metadata",
      ],
      required: true,
      default: "object_metadata",
      index: true,
    },
    status: {
      type: String,
      enum: ["processing", "completed", "failed_partial", "failed"],
      required: true,
      index: true,
    },
    salesforceApiVersion: { type: String, required: true, maxlength: 16 },
    objectCount: { type: Number, required: true, default: 0, min: 0 },
    fieldCount: { type: Number, required: true, default: 0, min: 0 },
    relationshipCount: { type: Number, required: true, default: 0, min: 0 },
    validationRuleCount: { type: Number, required: true, default: 0, min: 0 },
    recordTypeCount: { type: Number, required: true, default: 0, min: 0 },
    pageLayoutCount: { type: Number, required: true, default: 0, min: 0 },
    apexClassCount: { type: Number, required: true, default: 0, min: 0 },
    apexTriggerCount: { type: Number, required: true, default: 0, min: 0 },
    flowCount: { type: Number, required: true, default: 0, min: 0 },
    flowVersionCount: { type: Number, required: true, default: 0, min: 0 },
    flowElementCount: { type: Number, required: true, default: 0, min: 0 },
    flowConnectionCount: { type: Number, required: true, default: 0, min: 0 },
    profileCount: { type: Number, required: true, default: 0, min: 0 },
    permissionSetCount: { type: Number, required: true, default: 0, min: 0 },
    permissionSetGroupCount: { type: Number, required: true, default: 0, min: 0 },
    grantedObjectPermissionCount: { type: Number, required: true, default: 0, min: 0 },
    grantedFieldPermissionCount: { type: Number, required: true, default: 0, min: 0 },
    systemPermissionCount: { type: Number, required: true, default: 0, min: 0 },
    componentAccessCount: { type: Number, required: true, default: 0, min: 0 },
    lwcBundleCount: { type: Number, required: true, default: 0, min: 0 },
    lwcResourceCount: { type: Number, required: true, default: 0, min: 0 },
    failedComponentCount: { type: Number, required: true, default: 0, min: 0 },
    extractionCoverage: {
      discovered: { type: Number, default: 0, min: 0 },
      processed: { type: Number, default: 0, min: 0 },
      persisted: { type: Number, default: 0, min: 0 },
      unavailable: { type: Number, default: 0, min: 0 },
      failedApi: { type: Number, default: 0, min: 0 },
      failedPersist: { type: Number, default: 0, min: 0 },
      failureReasons: {
        type: [
          {
            code: { type: String, required: true },
            count: { type: Number, required: true, min: 1 },
            sample: { type: String, maxlength: 500 },
          },
        ],
        default: [],
      },
    },
    startedAt: { type: Date, required: true },
    completedAt: { type: Date },
    errorSummary: { type: String, maxlength: 2000 },
  },
  { timestamps: true },
);

salesforceMetadataSnapshotSchema.index(
  { workspaceId: 1, salesforceConnectionId: 1, version: -1 },
);

export const SalesforceMetadataSnapshot: Model<SalesforceMetadataSnapshotDocument> =
  mongoose.models.SalesforceMetadataSnapshot ??
  mongoose.model<SalesforceMetadataSnapshotDocument>(
    "SalesforceMetadataSnapshot",
    salesforceMetadataSnapshotSchema,
  );