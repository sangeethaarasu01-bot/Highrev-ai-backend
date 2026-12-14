import mongoose, { Schema, type HydratedDocument, type Model, Types } from "mongoose";

export type PasswordResetDocument = HydratedDocument<{
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

const passwordResetSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    tokenHash: { type: String, required: true, unique: true, select: false },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true },
);

passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PasswordReset: Model<PasswordResetDocument> =
  mongoose.models.PasswordReset ??
  mongoose.model<PasswordResetDocument>("PasswordReset", passwordResetSchema);