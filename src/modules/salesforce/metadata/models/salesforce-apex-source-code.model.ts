import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceApexSourceCodeDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  snapshotId: Types.ObjectId;
  componentType: "apex_class" | "apex_trigger" | "flow_version";
  salesforceId: string;
  storageKey: string;
  sha256: string;
  byteLength: number;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceApexSourceCodeSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    snapshotId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceMetadataSnapshot",
      required: true,
      index: true,
    },
    componentType: {
      type: String,
      enum: ["apex_class", "apex_trigger", "flow_version"],
      required: true,
    },
    salesforceId: { type: String, required: true, maxlength: 32 },
    storageKey: { type: String, required: true, unique: true, maxlength: 255 },
    sha256: { type: String, required: true, maxlength: 64 },
    byteLength: { type: Number, required: true, min: 0 },
    body: { type: String, required: true, select: false },
  },
  { timestamps: true },
);

export const SalesforceApexSourceCode: Model<SalesforceApexSourceCodeDocument> =
  mongoose.models.SalesforceApexSourceCode ??
  mongoose.model<SalesforceApexSourceCodeDocument>(
    "SalesforceApexSourceCode",
    salesforceApexSourceCodeSchema,
  );