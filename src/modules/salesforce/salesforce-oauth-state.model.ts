import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export type SalesforceEnvironment = "production" | "sandbox";

export type SalesforceOAuthStateDocument = HydratedDocument<{
  state: string;
  workspaceId: Types.ObjectId;
  userId: Types.ObjectId;
  environment: SalesforceEnvironment;
  connectionName?: string;
  instanceUrl?: string;
  oauthHost: string;
  codeVerifier: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const salesforceOAuthStateSchema = new Schema(
  {
    state: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 128,
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    environment: {
      type: String,
      enum: ["production", "sandbox"],
      required: true,
    },
    connectionName: { type: String, trim: true, maxlength: 120 },
    instanceUrl: { type: String, trim: true, maxlength: 512 },
    oauthHost: { type: String, required: true, trim: true, maxlength: 512 },
    codeVerifier: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
      select: false,
    },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true },
);

salesforceOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SalesforceOAuthState: Model<SalesforceOAuthStateDocument> =
  mongoose.models.SalesforceOAuthState ??
  mongoose.model<SalesforceOAuthStateDocument>(
    "SalesforceOAuthState",
    salesforceOAuthStateSchema,
  );