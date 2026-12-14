import type { Response } from "express";
import { AppError } from "../../middleware/error-handler.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import {
  generateSecurityToken,
  hashSecurityToken,
} from "../../utils/security-token.js";
import { User } from "../users/user.model.js";
import { toPublicUser, type PublicUser } from "../users/user.mapper.js";
import type { Env } from "../../config/env.js";
import { PasswordReset } from "./password-reset.model.js";
import { EmailVerification } from "./email-verification.model.js";
import { revokeAllSessionsForUser } from "./session.service.js";
import { createEmailService } from "../email/email.service.js";
import { getEnv } from "../../config/env.js";
import { sanitizeInternalRedirectPath } from "../../utils/safe-redirect-path.js";

const GENERIC_RESET_ACK =
  "If an account exists for that email, you will receive password reset instructions.";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function userRequiresEmailVerification(user: {
  googleId?: string;
  emailVerified: boolean;
}): boolean {
  if (user.googleId) {
    return false;
  }
  return !user.emailVerified;
}

export async function assertUserEmailVerifiedForWorkspaceAction(
  userId: string,
): Promise<void> {
  const user = await User.findById(userId).select("googleId emailVerified");
  if (!user) {
    throw new AppError("Unauthorized", 401);
  }
  if (userRequiresEmailVerification(user)) {
    throw new AppError(
      "Verify your email address before performing this action",
      403,
    );
  }
}

async function invalidateSignupVerifications(userId: string): Promise<void> {
  await EmailVerification.updateMany(
    { userId, purpose: "signup", consumedAt: { $exists: false } },
    { consumedAt: new Date() },
  );
}

export async function issueSignupVerificationEmail(
  user: { _id: { toString(): string }; email: string; fullName: string },
  env: Env = getEnv(),
  options?: { nextPath?: string | null },
): Promise<{ token?: string }> {
  await invalidateSignupVerifications(user._id.toString());

  const token = generateSecurityToken();
  const expiresAt = new Date(Date.now() + env.EMAIL_VERIFICATION_TTL_SECONDS * 1000);

  await EmailVerification.create({
    userId: user._id,
    email: normalizeEmail(user.email),
    purpose: "signup",
    tokenHash: hashSecurityToken(token),
    expiresAt,
  });

  const nextPath = sanitizeInternalRedirectPath(options?.nextPath);
  const verifyUrlBase = `${env.FRONTEND_URL}/verify-email?token=${encodeURIComponent(token)}`;
  const verifyUrl = nextPath
    ? `${verifyUrlBase}&next=${encodeURIComponent(nextPath)}`
    : verifyUrlBase;
  const emailService = createEmailService({ env });
  await emailService.sendEmailVerification({
    to: user.email,
    fullName: user.fullName,
    verifyUrl,
  });

  return env.EMAIL_PROVIDER === "console" ? { token } : {};
}

export async function requestPasswordReset(email: string): Promise<void> {
  const env = getEnv();
  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail }).select(
    "_id passwordHash isActive googleId",
  );

  if (!user?.isActive || !user.passwordHash) {
    return;
  }

  await PasswordReset.updateMany(
    { userId: user._id, consumedAt: { $exists: false } },
    { consumedAt: new Date() },
  );

  const token = generateSecurityToken();
  const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_SECONDS * 1000);

  await PasswordReset.create({
    userId: user._id,
    tokenHash: hashSecurityToken(token),
    expiresAt,
  });

  const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`;
  const emailService = createEmailService({ env });
  await emailService.sendPasswordResetEmail({
    to: normalizedEmail,
    resetUrl,
  });
}

export async function resetPasswordWithToken(
  token: string,
  newPassword: string,
): Promise<void> {
  const record = await PasswordReset.findOne({
    tokenHash: hashSecurityToken(token),
    consumedAt: { $exists: false },
  }).select("+tokenHash");

  if (!record || record.expiresAt.getTime() <= Date.now()) {
    throw new AppError("Invalid or expired password reset link", 400);
  }

  const user = await User.findById(record.userId).select("+passwordHash");
  if (!user?.isActive) {
    throw new AppError("Invalid or expired password reset link", 400);
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();

  record.consumedAt = new Date();
  await record.save();

  await revokeAllSessionsForUser(user._id.toString());
}

export async function verifyEmailWithToken(token: string): Promise<PublicUser> {
  const record = await EmailVerification.findOne({
    tokenHash: hashSecurityToken(token),
    consumedAt: { $exists: false },
  }).select("+tokenHash");

  if (!record || record.expiresAt.getTime() <= Date.now()) {
    throw new AppError("Invalid or expired verification link", 400);
  }

  const user = await User.findById(record.userId);
  if (!user?.isActive) {
    throw new AppError("Invalid or expired verification link", 400);
  }

  if (record.purpose === "signup") {
    if (normalizeEmail(user.email) !== record.email) {
      throw new AppError("Invalid or expired verification link", 400);
    }
    user.emailVerified = true;
  } else if (record.purpose === "email_change") {
    const nextEmail = normalizeEmail(record.email);
    const conflict = await User.findOne({ email: nextEmail }).select("_id");
    if (conflict && conflict._id.toString() !== user._id.toString()) {
      throw new AppError("That email address is already in use", 409);
    }
    user.email = nextEmail;
    user.emailVerified = true;
    user.pendingEmail = undefined;
  }

  record.consumedAt = new Date();
  await record.save();
  await user.save();

  await EmailVerification.updateMany(
    {
      userId: user._id,
      consumedAt: { $exists: false },
      _id: { $ne: record._id },
    },
    { consumedAt: new Date() },
  );

  return toPublicUser(user);
}

export async function resendEmailVerification(
  userId: string,
  options?: { nextPath?: string | null },
): Promise<{ token?: string }> {
  const user = await User.findById(userId);
  if (!user?.isActive) {
    throw new AppError("Unauthorized", 401);
  }
  if (user.googleId || user.emailVerified) {
    throw new AppError("Email address is already verified", 400);
  }

  return issueSignupVerificationEmail(
    { _id: user._id, email: user.email, fullName: user.fullName },
    getEnv(),
    options,
  );
}

export async function updateUserProfile(
  userId: string,
  input: { fullName?: string },
): Promise<PublicUser> {
  const user = await User.findById(userId);
  if (!user?.isActive) {
    throw new AppError("Unauthorized", 401);
  }

  if (input.fullName !== undefined) {
    user.fullName = input.fullName.trim();
  }

  await user.save();
  return toPublicUser(user);
}

export async function requestEmailChange(
  userId: string,
  newEmail: string,
): Promise<{ token?: string }> {
  const env = getEnv();
  const user = await User.findById(userId);
  if (!user?.isActive) {
    throw new AppError("Unauthorized", 401);
  }

  const normalized = normalizeEmail(newEmail);
  if (normalized === user.email) {
    throw new AppError("That is already your email address", 400);
  }

  const conflict = await User.findOne({ email: normalized }).select("_id");
  if (conflict && conflict._id.toString() !== userId) {
    throw new AppError("That email address is already in use", 409);
  }

  await EmailVerification.updateMany(
    {
      userId,
      purpose: "email_change",
      consumedAt: { $exists: false },
    },
    { consumedAt: new Date() },
  );

  const token = generateSecurityToken();
  const expiresAt = new Date(Date.now() + env.EMAIL_VERIFICATION_TTL_SECONDS * 1000);

  await EmailVerification.create({
    userId,
    email: normalized,
    purpose: "email_change",
    tokenHash: hashSecurityToken(token),
    expiresAt,
  });

  user.pendingEmail = normalized;
  await user.save();

  const verifyUrl = `${env.FRONTEND_URL}/verify-email?token=${encodeURIComponent(token)}`;
  await createEmailService({ env }).sendEmailVerification({
    to: normalized,
    fullName: user.fullName,
    verifyUrl,
  });

  return env.EMAIL_PROVIDER === "console" ? { token } : {};
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  res: Response,
  env: Env,
  currentSessionToken?: string,
): Promise<void> {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user?.isActive || !user.passwordHash) {
    throw new AppError("Unable to change password for this account", 400);
  }

  const valid = await verifyPassword(user.passwordHash, currentPassword);
  if (!valid) {
    throw new AppError("Current password is incorrect", 401);
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();

  await revokeAllSessionsForUser(userId, currentSessionToken);
}

export async function logoutAllDevices(
  userId: string,
  currentSessionToken?: string,
): Promise<void> {
  await revokeAllSessionsForUser(userId, currentSessionToken);
}

export function passwordResetAckMessage(): string {
  return GENERIC_RESET_ACK;
}