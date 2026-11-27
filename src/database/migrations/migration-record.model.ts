import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";
import { DEFAULT_SCHEMA_OPTIONS } from "../schema-conventions.js";

export type MigrationStatus = "applied" | "failed";

export type MigrationRecordDocument = HydratedDocument<{
  migrationId: string;
  version: number;
  status: MigrationStatus;
  appliedAt?: Date;
  failedAt?: Date;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const migrationRecordSchema = new Schema(
  {
    migrationId: { type: String, required: true, unique: true, trim: true },
    version: { type: Number, required: true, index: true },
    status: {
      type: String,
      required: true,
      enum: ["applied", "failed"],
    },
    appliedAt: { type: Date },
    failedAt: { type: Date },
    errorMessage: { type: String },
  },
  DEFAULT_SCHEMA_OPTIONS,
);

export const MigrationRecord: Model<MigrationRecordDocument> =
  mongoose.models.MigrationRecord ??
  mongoose.model<MigrationRecordDocument>(
    "MigrationRecord",
    migrationRecordSchema,
  );