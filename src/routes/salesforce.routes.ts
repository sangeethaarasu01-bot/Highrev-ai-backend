import { Router } from "express";
import type { Env } from "../config/env.js";
import type { Logger } from "pino";
import {
  createRequireAuth,
  createRequireWorkspaceRole,
} from "../middleware/auth.js";
import { createRequireWorkspaceQueryMembership } from "../middleware/salesforce-auth.js";
import { createSalesforceOAuthClient } from "../modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../modules/salesforce/salesforce.service.js";
import { createSalesforceController } from "../modules/salesforce/salesforce.controller.js";
import type { RateLimitRequestHandler } from "express-rate-limit";

export type SalesforceRouterDeps = {
  env: Env;
  logger: Logger;
  oauthClient?: ReturnType<typeof createSalesforceOAuthClient>;
  connectRateLimit?: RateLimitRequestHandler;
};

export function createSalesforceRouter(deps: SalesforceRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.env);
  const requireWorkspaceQuery = createRequireWorkspaceQueryMembership();
  const oauthClient = deps.oauthClient ?? createSalesforceOAuthClient(deps.env);
  const service = createSalesforceService({
    env: deps.env,
    oauthClient,
    logger: deps.logger,
  });
  const controller = createSalesforceController({ env: deps.env, service });

  const memberAccess = [
    requireAuth,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
  ];

  const adminAccess = [
    requireAuth,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("admin"),
  ];

  const connectGuards = deps.connectRateLimit
    ? [...memberAccess.slice(0, 1), deps.connectRateLimit, ...memberAccess.slice(1)]
    : memberAccess;

  router.get("/connect", ...connectGuards, controller.connect);
  router.post("/connect", ...connectGuards, controller.connect);
  router.get("/callback", controller.callback);
  router.get("/connections", ...memberAccess, controller.listConnections);
  router.get("/connections/:id", ...memberAccess, controller.getConnection);
  router.post("/connections/:id/refresh", ...memberAccess, controller.refreshConnection);
  router.post("/connections/:id/validate", ...memberAccess, controller.validateConnection);
  router.delete("/connections/:id", ...adminAccess, controller.disconnectConnection);

  return router;
}