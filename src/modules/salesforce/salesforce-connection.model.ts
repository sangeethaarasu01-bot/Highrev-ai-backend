import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { SalesforceEnvironment } from "./salesforce-oauth-state.model.js";

export type SalesforceConnectionStatus =
  | "active"
  | "expired"
  | "revoked"
  | "error";

export type SalesforceConnectionDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  connectedBy: Types.ObjectId;
  salesforceOrgId: string;
  salesforceUserId: string;
  organizationName: string;
  connectionLabel?: string;
  username: string;
  email?: string;
  instanceUrl: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  tokenExpiresAt?: Date;
  connectionStatus: SalesforceConnectionStatus;
  environment: SalesforceEnvironment;
  lastConnectedAt: Date;
  lastValidatedAt?: Date;
  statusMessage?: string;
  disconnectedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceConnectionSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    connectedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    salesforceOrgId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    salesforceUserId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    organizationName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    connectionLabel: { type: String, trim: true, maxlength: 120 },
    username: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    email: { type: String, trim: true, lowercase: true, maxlength: 320 },
    instanceUrl: { type: String, required: true, trim: true, maxlength: 512 },
    accessTokenEncrypted: { type: String, required: true, select: false },
    refreshTokenEncrypted: { type: String, select: false },
    tokenExpiresAt: { type: Date },
    connectionStatus: {
      type: String,
      enum: ["active", "expired", "revoked", "error"],
      required: true,
      default: "active",
      index: true,
    },
    environment: {
      type: String,
      enum: ["production", "sandbox"],
      required: true,
    },
    lastConnectedAt: { type: Date, required: true },
    lastValidatedAt: { type: Date },
    statusMessage: { type: String, maxlength: 500 },
    disconnectedAt: { type: Date },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.accessTokenEncrypted;
        delete ret.refreshTokenEncrypted;
        return ret;
      },
    },
  },
);

salesforceConnectionSchema.index(
  { workspaceId: 1, salesforceOrgId: 1 },
  { unique: true },
);

export const SalesforceConnection: Model<SalesforceConnectionDocument> =
  mongoose.models.SalesforceConnection ??
  mongoose.model<SalesforceConnectionDocument>(
    "SalesforceConnection",
    salesforceConnectionSchema,
  );