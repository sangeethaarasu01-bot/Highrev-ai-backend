import type { Response } from "express";
import type { Env } from "../../config/env.js";
import {
  generateSessionToken,
  hashSessionToken,
} from "../../utils/session-token.js";
import { Session } from "./session.model.js";
export type SessionIssueResult = {
  token: string;
  expiresAt: Date;
};

export function setSessionCookie(
  res: Response,
  env: Env,
  token: string,
  expiresAt: Date,
): void {
  const maxAgeMs = Math.max(expiresAt.getTime() - Date.now(), 0);
  res.cookie(env.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: maxAgeMs,
    path: "/",
  });
}

export function clearSessionCookie(res: Response, env: Env): void {
  res.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export async function createSession(
  userId: string,
  ttlSeconds: number,
): Promise<SessionIssueResult> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  await Session.create({
    tokenHash,
    userId,
    expiresAt,
  });

  return { token, expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await Session.deleteOne({ tokenHash });
}

export async function revokeAllSessionsForUser(
  userId: string,
  exceptToken?: string,
): Promise<void> {
  const exceptHash = exceptToken ? hashSessionToken(exceptToken) : undefined;
  const filter: Record<string, unknown> = { userId };
  if (exceptHash) {
    filter.tokenHash = { $ne: exceptHash };
  }
  await Session.deleteMany(filter);
}

export async function findUserIdBySessionToken(
  token: string,
): Promise<string | null> {
  const tokenHash = hashSessionToken(token);
  const session = await Session.findOne({
    tokenHash,
    expiresAt: { $gt: new Date() },
  }).exec();

  if (!session) {
    return null;
  }

  return session.userId.toString();
}

export async function assertSessionStoresOnlyHashedToken(
  token: string,
): Promise<boolean> {
  const tokenHash = hashSessionToken(token);
  const session = await Session.findOne({ tokenHash }).select("+tokenHash").exec();
  if (!session) return false;
  return session.tokenHash === tokenHash && session.tokenHash !== token;
}