import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type MetadataExtractionJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export type MetadataExtractionJobType =
  | "object_metadata"
  | "apex_metadata"
  | "flow_metadata"
  | "security_metadata"
  | "lwc_metadata";

export type MetadataExtractionJobDocument = HydratedDocument<{
  jobType: MetadataExtractionJobType;
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: MetadataExtractionJobStatus;
  progressPercent: number;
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
  snapshotId?: Types.ObjectId;
  errorMessage?: string;
  errorCode?: string;
  retryCount: number;
  maxRetries: number;
  partialFailure: boolean;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const metadataExtractionJobSchema = new Schema(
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
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    jobType: {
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
      enum: ["pending", "processing", "completed", "failed"],
      required: true,
      default: "pending",
      index: true,
    },
    progressPercent: { type: Number, required: true, default: 0, min: 0, max: 100 },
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
    snapshotId: { type: Schema.Types.ObjectId, ref: "SalesforceMetadataSnapshot" },
    errorMessage: { type: String, maxlength: 2000 },
    errorCode: { type: String, maxlength: 120 },
    retryCount: { type: Number, required: true, default: 0, min: 0 },
    maxRetries: { type: Number, required: true, default: 3, min: 0 },
    partialFailure: { type: Boolean, required: true, default: false },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

metadataExtractionJobSchema.index(
  { workspaceId: 1, salesforceConnectionId: 1, createdAt: -1 },
);
metadataExtractionJobSchema.index(
  { workspaceId: 1, status: 1, updatedAt: -1 },
);

export const MetadataExtractionJob: Model<MetadataExtractionJobDocument> =
  mongoose.models.MetadataExtractionJob ??
  mongoose.model<MetadataExtractionJobDocument>(
    "MetadataExtractionJob",
    metadataExtractionJobSchema,
  );