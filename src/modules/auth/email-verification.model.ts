import mongoose, { Schema, type HydratedDocument, type Model, Types } from "mongoose";

export type EmailVerificationPurpose = "signup" | "email_change";

export type EmailVerificationDocument = HydratedDocument<{
  userId: Types.ObjectId;
  email: string;
  purpose: EmailVerificationPurpose;
  tokenHash: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const emailVerificationSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 320 },
    purpose: {
      type: String,
      required: true,
      enum: ["signup", "email_change"],
    },
    tokenHash: { type: String, required: true, unique: true, select: false },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true },
);

emailVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailVerification: Model<EmailVerificationDocument> =
  mongoose.models.EmailVerification ??
  mongoose.model<EmailVerificationDocument>(
    "EmailVerification",
    emailVerificationSchema,
  );