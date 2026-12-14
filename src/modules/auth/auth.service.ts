import { AppError } from "../../middleware/error-handler.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { User } from "../users/user.model.js";
import { toPublicUser, type PublicUser } from "../users/user.mapper.js";
import type { RegisterInput, LoginInput } from "./auth.validation.js";
import {
  WorkspaceMembership,
  type WorkspaceRole,
} from "../memberships/membership.model.js";
import type { WorkspaceDocument } from "../workspaces/workspace.model.js";
import type { Env } from "../../config/env.js";
import type { Response } from "express";
import {
  clearSessionCookie,
  createSession,
  revokeSessionByToken,
  setSessionCookie,
} from "./session.service.js";
import { issueSignupVerificationEmail } from "./account.service.js";

export type WorkspaceMembershipSummary = {
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  workspaceStatus: string;
  role: WorkspaceRole;
  membershipStatus: string;
  joinedAt: string;
};

const INVALID_CREDENTIALS = "Invalid credentials";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function registerUser(
  input: RegisterInput,
): Promise<PublicUser> {
  const email = normalizeEmail(input.email);

  const existing = await User.findOne({ email }).select("_id").lean();
  if (existing) {
    throw new AppError(
      "Unable to complete registration with the provided details",
      409,
    );
  }

  const passwordHash = await hashPassword(input.password);

  const user = await User.create({
    fullName: input.fullName.trim(),
    email,
    passwordHash,
    isActive: true,
    emailVerified: false,
  });

  return toPublicUser(user);
}

export async function registerUserWithVerification(
  input: RegisterInput,
  env: Env,
  options?: { nextPath?: string | null },
): Promise<{ user: PublicUser; verificationToken?: string }> {
  const user = await registerUser(input);
  const dbUser = await User.findById(user.id);
  if (!dbUser) {
    throw new AppError("Unable to complete registration", 500);
  }
  const emailResult = await issueSignupVerificationEmail(
    {
      _id: dbUser._id,
      email: dbUser.email,
      fullName: dbUser.fullName,
    },
    env,
    options,
  );
  return { user, verificationToken: emailResult.token };
}

export async function loginUser(
  input: LoginInput,
  res: Response,
  env: Env,
): Promise<PublicUser> {
  const email = normalizeEmail(input.email);

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) {
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  if (!user.isActive) {
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  if (!user.passwordHash) {
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  const passwordValid = await verifyPassword(user.passwordHash, input.password);
  if (!passwordValid) {
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  const session = await createSession(
    user._id.toString(),
    env.SESSION_TTL_SECONDS,
  );
  setSessionCookie(res, env, session.token, session.expiresAt);

  user.passwordHash = "";
  return toPublicUser(user);
}

export async function logoutUser(
  token: string | undefined,
  res: Response,
  env: Env,
): Promise<void> {
  if (token) {
    await revokeSessionByToken(token);
  }
  clearSessionCookie(res, env);
}

export async function getCurrentUserProfile(
  userId: string,
): Promise<{
  user: PublicUser;
  workspaces: WorkspaceMembershipSummary[];
}> {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError("Unauthorized", 401);
  }

  const memberships = await WorkspaceMembership.find({
    userId,
    status: "active",
  })
    .populate<{ workspaceId: WorkspaceDocument }>("workspaceId")
    .sort({ joinedAt: -1 })
    .exec();

  const workspaces: WorkspaceMembershipSummary[] = memberships
    .filter(
      (membership) =>
        membership.workspaceId && membership.workspaceId.status === "active",
    )
    .map((membership) => ({
      workspaceId: membership.workspaceId._id.toString(),
      workspaceName: membership.workspaceId.name,
      workspaceSlug: membership.workspaceId.slug,
      workspaceStatus: membership.workspaceId.status,
      role: membership.role,
      membershipStatus: membership.status,
      joinedAt: membership.joinedAt.toISOString(),
    }));

  return {
    user: toPublicUser(user),
    workspaces,
  };
}