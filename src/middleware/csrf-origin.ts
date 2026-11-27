import type { NextFunction, Request, Response } from "express";
import type { Env } from "../config/env.js";
import { sendFailure } from "../utils/api-response.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizeOrigin(value: string): string {
  return value.replace(/\/$/, "");
}

export function createOriginValidationMiddleware(env: Env) {
  const allowedOrigin = normalizeOrigin(env.FRONTEND_URL);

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

    if (origin && origin === allowedOrigin) {
      next();
      return;
    }

    if (referer) {
      try {
        const refererOrigin = normalizeOrigin(new URL(referer).origin);
        if (refererOrigin === allowedOrigin) {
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