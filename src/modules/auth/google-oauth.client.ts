import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";

export type GoogleTokenResponse = {
  access_token: string;
  expires_in: number;
  token_type: string;
  scope?: string;
  refresh_token?: string;
  id_token?: string;
};

export type GoogleUserInfo = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
};

export type GoogleOAuthClient = {
  buildAuthorizationUrl: (input: { state: string }) => string;
  exchangeAuthorizationCode: (input: { code: string }) => Promise<GoogleTokenResponse>;
  fetchUserInfo: (accessToken: string) => Promise<GoogleUserInfo>;
};

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const SCOPES = ["openid", "email", "profile"].join(" ");

export function createGoogleOAuthClient(env: Env): GoogleOAuthClient {
  return {
    buildAuthorizationUrl({ state }) {
      const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: env.GOOGLE_OAUTH_CALLBACK_URL,
        response_type: "code",
        scope: SCOPES,
        state,
        access_type: "online",
        prompt: "select_account",
      });
      return `${AUTHORIZE_URL}?${params.toString()}`;
    },

    async exchangeAuthorizationCode({ code }) {
      const body = new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_OAUTH_CALLBACK_URL,
        grant_type: "authorization_code",
      });

      const response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });

      if (!response.ok) {
        throw new AppError("Google token exchange failed", 502);
      }

      return (await response.json()) as GoogleTokenResponse;
    },

    async fetchUserInfo(accessToken) {
      const response = await fetch(USERINFO_URL, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!response.ok) {
        throw new AppError("Google user profile request failed", 502);
      }

      return (await response.json()) as GoogleUserInfo;
    },
  };
}