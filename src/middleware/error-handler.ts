import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import type { Logger } from "pino";

export class AppError extends Error {
  readonly statusCode: number;
  readonly isOperational: boolean;
  readonly details?: unknown;

  constructor(
    message: string,
    statusCode = 500,
    options?: { isOperational?: boolean; details?: unknown },
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.isOperational = options?.isOperational ?? true;
    this.details = options?.details;
  }
}

export type ErrorHandlerDeps = {
  logger: Logger;
  isProduction: boolean;
};

export function createErrorHandler(deps: ErrorHandlerDeps) {
  const { logger, isProduction } = deps;

  return (
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
  ): void => {
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({
        success: false,
        message: "Invalid JSON in request body",
        errors: [],
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: err.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    if (err instanceof AppError) {
      const errors =
        Array.isArray(err.details)
          ? err.details.map((item) =>
              typeof item === "object" && item !== null && "message" in item
                ? {
                    field:
                      "field" in item
                        ? String((item as { field?: string }).field)
                        : undefined,
                    message: String((item as { message: string }).message),
                  }
                : { message: String(item) },
            )
          : [];
      res.status(err.statusCode).json({
        success: false,
        message: err.message,
        errors,
      });
      return;
    }

    logger.error({ err }, "Unhandled error");

    res.status(500).json({
      success: false,
      message: isProduction
        ? "Internal server error"
        : err instanceof Error
          ? err.message
          : "Internal server error",
      errors: [],
    });
  };
}