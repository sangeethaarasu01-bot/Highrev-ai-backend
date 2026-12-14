import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { sendSuccess } from "../../utils/api-response.js";
import {
  salesforceCallbackQuerySchema,
  salesforceConnectBodySchema,
  salesforceConnectQuerySchema,
  salesforceWorkspaceQuerySchema,
} from "./salesforce.validation.js";
import type { createSalesforceService } from "./salesforce.service.js";

export type SalesforceControllerDeps = {
  env: Env;
  service: ReturnType<typeof createSalesforceService>;
};

export function createSalesforceController(deps: SalesforceControllerDeps) {
  const { env, service } = deps;

  return {
    connect: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        let result: Awaited<ReturnType<typeof service.beginConnect>>;
        if (req.method === "POST") {
          const body = salesforceConnectBodySchema.parse(req.body);
          result = await service.beginConnect(
            req.authUserId,
            body.workspaceId,
            body.environment,
            {
              connectionName: body.connectionName,
              instanceUrl: body.instanceUrl,
            },
          );
        } else {
          const query = salesforceConnectQuerySchema.parse(req.query);
          result = await service.beginConnect(
            req.authUserId,
            query.workspaceId,
            query.environment,
          );
        }
        sendSuccess(res, result, {
          message: "Salesforce authorization URL generated",
        });
      } catch (error) {
        next(error);
      }
    },

    callback: async (
      req: Request,
      res: Response,
      _next: NextFunction,
    ): Promise<void> => {
      try {
        const query = salesforceCallbackQuerySchema.parse(req.query);

        if (query.error) {
          const redirectUrl = new URL(env.SALESFORCE_OAUTH_SUCCESS_REDIRECT_URL);
          redirectUrl.searchParams.set("status", "error");
          redirectUrl.searchParams.set(
            "message",
            query.error_description ?? query.error,
          );
          res.redirect(302, redirectUrl.toString());
          return;
        }

        const { redirectUrl } = await service.completeOAuthCallback({
          code: query.code,
          state: query.state,
          error: query.error,
          errorDescription: query.error_description,
        });
        res.redirect(302, redirectUrl);
      } catch (error) {
        const message = formatOAuthCallbackError(error);
        const redirectUrl = new URL(env.SALESFORCE_OAUTH_SUCCESS_REDIRECT_URL);
        redirectUrl.searchParams.set("status", "error");
        redirectUrl.searchParams.set("message", message);
        res.redirect(302, redirectUrl.toString());
      }
    },

    listConnections: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = salesforceWorkspaceQuerySchema.parse(req.query);
        const connections = await service.listConnections(
          req.authUserId,
          query.workspaceId,
        );
        sendSuccess(res, { connections }, {
          message: "Salesforce connections retrieved",
        });
      } catch (error) {
        next(error);
      }
    },

    getConnection: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = salesforceWorkspaceQuerySchema.parse(req.query);
        const connectionId = normalizeParam(req.params.id);
        if (!connectionId) {
          throw new Error("Missing connection id");
        }
        const connection = await service.getConnection(
          req.authUserId,
          query.workspaceId,
          connectionId,
        );
        sendSuccess(res, { connection }, {
          message: "Salesforce connection retrieved",
        });
      } catch (error) {
        next(error);
      }
    },

    refreshConnection: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = salesforceWorkspaceQuerySchema.parse(req.query);
        const connectionId = normalizeParam(req.params.id);
        if (!connectionId) {
          throw new Error("Missing connection id");
        }
        const connection = await service.refreshConnection(
          req.authUserId,
          query.workspaceId,
          connectionId,
        );
        sendSuccess(res, { connection }, {
          message: "Salesforce connection refreshed",
        });
      } catch (error) {
        next(error);
      }
    },

    validateConnection: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = salesforceWorkspaceQuerySchema.parse(req.query);
        const connectionId = normalizeParam(req.params.id);
        if (!connectionId) {
          throw new Error("Missing connection id");
        }
        const connection = await service.validateConnection(
          req.authUserId,
          query.workspaceId,
          connectionId,
        );
        sendSuccess(res, { connection }, {
          message: "Salesforce connection validated",
        });
      } catch (error) {
        next(error);
      }
    },

    disconnectConnection: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = salesforceWorkspaceQuerySchema.parse(req.query);
        const connectionId = normalizeParam(req.params.id);
        if (!connectionId) {
          throw new Error("Missing connection id");
        }
        await service.disconnectConnection(
          req.authUserId,
          query.workspaceId,
          connectionId,
        );
        sendSuccess(res, { disconnected: true }, {
          message: "Salesforce connection disconnected",
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function formatOAuthCallbackError(error: unknown): string {
  if (error instanceof AppError) {
    return error.message;
  }
  if (error instanceof ZodError) {
    return error.errors[0]?.message ?? "Invalid Salesforce OAuth callback";
  }
  return "Salesforce connection failed";
}