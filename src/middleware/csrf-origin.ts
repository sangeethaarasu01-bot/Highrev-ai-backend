import type { NextFunction, Request, Response } from "express";
import type { Env } from "../config/env.js";
import { sendFailure } from "../utils/api-response.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizeOrigin(value: string): string {
  return value.replace(/\/$/, "");
}

export function buildAllowedFrontendOrigins(
  frontendUrl: string,
  nodeEnv: string,
): Set<string> {
  const allowed = new Set<string>([normalizeOrigin(frontendUrl)]);
  if (nodeEnv === "development") {
    try {
      const parsed = new URL(frontendUrl);
      if (parsed.hostname === "localhost") {
        allowed.add(
          normalizeOrigin(
            `${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ""}`,
          ),
        );
      } else if (parsed.hostname === "127.0.0.1") {
        allowed.add(
          normalizeOrigin(
            `${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ""}`,
          ),
        );
      }
    } catch {
      // ignore invalid FRONTEND_URL
    }
  }
  return allowed;
}

export function createOriginValidationMiddleware(env: Env) {
  const allowedOrigins = buildAllowedFrontendOrigins(
    env.FRONTEND_URL,
    env.NODE_ENV,
  );

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!MUTATING_METHODS.has(req.method)) {
      next();
      return;
    }

    if (req.path === "/api/health") {
      next();
      return;
    }

    const origin = req.headers.origin
      ? normalizeOrigin(req.headers.origin)
      : undefined;

  const referer = req.headers.referer;

    if (origin && allowedOrigins.has(origin)) {
      next();
      return;
    }

    if (referer) {
      try {
        const refererOrigin = normalizeOrigin(new URL(referer).origin);
        if (allowedOrigins.has(refererOrigin)) {
          next();
          return;
        }
      } catch {
        // ignore invalid referer
      }
    }

    if (env.NODE_ENV === "test" && !origin && !referer) {
      next();
      return;
    }

    sendFailure(res, "Origin validation failed", { status: 403 });
  };
}