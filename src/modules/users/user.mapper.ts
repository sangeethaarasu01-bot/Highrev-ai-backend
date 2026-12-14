import type { UserDocument } from "./user.model.js";

export type PublicUser = {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  emailVerified: boolean;
  pendingEmail?: string;
  canChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
};

export function toPublicUser(user: UserDocument): PublicUser {
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    isActive: user.isActive,
    emailVerified: user.emailVerified,
    pendingEmail: user.pendingEmail,
    canChangePassword: !user.googleId,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}