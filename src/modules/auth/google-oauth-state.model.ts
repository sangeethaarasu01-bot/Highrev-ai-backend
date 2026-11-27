import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export type GoogleOAuthStateDocument = HydratedDocument<{
  state: string;
  returnTo: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const googleOAuthStateSchema = new Schema(
  {
    state: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 128,
    },
    returnTo: { type: String, required: true, trim: true, maxlength: 512 },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true },
);

googleOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GoogleOAuthState: Model<GoogleOAuthStateDocument> =
  mongoose.models.GoogleOAuthState ??
  mongoose.model<GoogleOAuthStateDocument>(
    "GoogleOAuthState",
    googleOAuthStateSchema,
  );