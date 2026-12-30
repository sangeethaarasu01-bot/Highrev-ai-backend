import rateLimit from "express-rate-limit";
import type { Env } from "../config/env.js";
import { sendFailure } from "../utils/api-response.js";

function createLimiter(env: Env, max: number) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.NODE_ENV === "test" ? 10_000 : max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      sendFailure(res, "Too many requests. Please try again later.", {
        status: 429,
      });
    },
  });
}

export function createRegisterRateLimit(env: Env) {
  return createLimiter(env, env.RATE_LIMIT_REGISTER_MAX);
}

export function createLoginRateLimit(env: Env) {
  return createLimiter(env, env.RATE_LIMIT_LOGIN_MAX);
}

export function createPasswordResetRateLimit(env: Env) {
  return createLimiter(env, env.RATE_LIMIT_PASSWORD_RESET_MAX);
}

export function createSalesforceConnectRateLimit(env: Env) {
  return createLimiter(env, env.RATE_LIMIT_SALESFORCE_CONNECT_MAX);
}

export function createSalesforceMetadataExtractRateLimit(env: Env) {
  return createLimiter(env, env.RATE_LIMIT_SALESFORCE_METADATA_EXTRACT_MAX);
}

export function createProjectCreateRateLimit(env: Env) {
  return createLimiter(env, env.RATE_LIMIT_PROJECT_CREATE_MAX);
}