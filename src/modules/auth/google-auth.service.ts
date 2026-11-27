import { randomBytes } from "node:crypto";
import type { Response } from "express";
import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../utils/password.js";
import { User } from "../users/user.model.js";
import { toPublicUser, type PublicUser } from "../users/user.mapper.js";
import {
  createSession,
  setSessionCookie,
} from "./session.service.js";
import { GoogleOAuthState } from "./google-oauth-state.model.js";
import type { GoogleOAuthClient, GoogleUserInfo } from "./google-oauth.client.js";

export type GoogleAuthServiceDeps = {
  env: Env;
  oauthClient: GoogleOAuthClient;
};

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function sanitizeOAuthReturnTo(value: string | undefined): string {
  const fallback = "/overview";
  if (!value?.trim()) {
    return fallback;
  }
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//")) {
    return fallback;
  }
  return path;
}

export function buildGoogleAuthRedirectUrl(env: Env, returnPath: string): string {
  return new URL(returnPath, env.FRONTEND_URL).toString();
}

export function buildGoogleAuthErrorRedirectUrl(env: Env, message: string): string {
  const url = new URL("/login", env.FRONTEND_URL);
  url.searchParams.set("google_error", message);
  return url.toString();
}

export function createGoogleAuthService(deps: GoogleAuthServiceDeps) {
  const { env, oauthClient } = deps;

  return {
    async beginSignIn(returnTo: string): Promise<{ authorizationUrl: string }> {
      const state = randomBytes(32).toString("base64url");
      const expiresAt = new Date(
        Date.now() + env.GOOGLE_OAUTH_STATE_TTL_SECONDS * 1000,
      );

      await GoogleOAuthState.create({
        state,
        returnTo: sanitizeOAuthReturnTo(returnTo),
        expiresAt,
      });

      return {
        authorizationUrl: oauthClient.buildAuthorizationUrl({ state }),
      };
    },

    async completeCallback(input: {
      code?: string;
      state?: string;
      error?: string;
      errorDescription?: string;
      res: Response;
    }): Promise<{ redirectUrl: string }> {
      if (input.error) {
        const message = input.errorDescription ?? input.error;
        return {
          redirectUrl: buildGoogleAuthErrorRedirectUrl(env, message),
        };
      }

      if (!input.code || !input.state) {
        return {
          redirectUrl: buildGoogleAuthErrorRedirectUrl(
            env,
            "Missing Google authorization response",
          ),
        };
      }

      const oauthState = await GoogleOAuthState.findOne({
        state: input.state,
        consumedAt: { $exists: false },
      });

      if (!oauthState || oauthState.expiresAt.getTime() < Date.now()) {
        return {
          redirectUrl: buildGoogleAuthErrorRedirectUrl(env, "Invalid or expired sign-in session"),
        };
      }

      try {
        const tokenResponse = await oauthClient.exchangeAuthorizationCode({
          code: input.code,
        });
        const profile = await oauthClient.fetchUserInfo(tokenResponse.access_token);
        await signInWithGoogleProfile(profile, input.res, env);

        oauthState.consumedAt = new Date();
        await oauthState.save();

        return {
          redirectUrl: buildGoogleAuthRedirectUrl(env, oauthState.returnTo),
        };
      } catch (error) {
        const message =
          error instanceof AppError
            ? error.message
            : "Google sign-in could not be completed";
        return {
          redirectUrl: buildGoogleAuthErrorRedirectUrl(env, message),
        };
      }
    },
  };
}

export async function signInWithGoogleProfile(
  profile: GoogleUserInfo,
  res: Response,
  env: Env,
): Promise<PublicUser> {
  if (!profile.sub) {
    throw new AppError("Google profile is missing subject", 400);
  }

  if (!profile.email) {
    throw new AppError("Google account must share an email address", 400);
  }

  const email = normalizeEmail(profile.email);
  const fullName =
    profile.name?.trim() ||
    [profile.given_name, profile.family_name].filter(Boolean).join(" ").trim() ||
    email.split("@")[0] ||
    "HighRev User";

  let user =
    (await User.findOne({ googleId: profile.sub })) ??
    (await User.findOne({ email }));

  if (user) {
    if (!user.isActive) {
      throw new AppError("Account is not active", 403);
    }

    if (user.googleId && user.googleId !== profile.sub) {
      throw new AppError("This email is linked to a different Google account", 409);
    }

    if (!user.googleId) {
      user.googleId = profile.sub;
    }

    if (profile.email_verified) {
      user.emailVerified = true;
    }

    if (!user.fullName?.trim()) {
      user.fullName = fullName;
    }

    await user.save();
  } else {
    const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
    user = await User.create({
      fullName,
      email,
      googleId: profile.sub,
      passwordHash,
      isActive: true,
      emailVerified: Boolean(profile.email_verified),
    });
  }

  const session = await createSession(user._id.toString(), env.SESSION_TTL_SECONDS);
  setSessionCookie(res, env, session.token, session.expiresAt);

  return toPublicUser(user);
}