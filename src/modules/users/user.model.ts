import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export type UserDocument = HydratedDocument<{
  fullName: string;
  email: string;
  passwordHash?: string;
  googleId?: string;
  isActive: boolean;
  emailVerified: boolean;
  pendingEmail?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

const userSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 320,
    },
    passwordHash: { type: String, select: false },
    googleId: { type: String, trim: true, sparse: true, unique: true },
    isActive: { type: Boolean, required: true, default: true },
    emailVerified: { type: Boolean, required: true, default: false },
    pendingEmail: { type: String, trim: true, lowercase: true, maxlength: 320 },
  },
  { timestamps: true },
);

export const User: Model<UserDocument> =
  mongoose.models.User ?? mongoose.model<UserDocument>("User", userSchema);