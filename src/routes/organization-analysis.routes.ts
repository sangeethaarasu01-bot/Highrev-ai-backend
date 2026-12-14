import { Router } from "express";
import type { Env } from "../config/env.js";
import type { Logger } from "pino";
import {
  createRequireAuth,
  createRequireWorkspaceRole,
} from "../middleware/auth.js";
import { createRequireWorkspaceQueryMembership } from "../middleware/salesforce-auth.js";
import { createOrganizationAnalysisController } from "../modules/organization-analysis/organization-analysis.controller.js";
import { createOrganizationAnalysisService } from "../modules/organization-analysis/organization-analysis.service.js";
import type { ClaudeClient } from "../modules/organization-analysis/claude.client.js";

export type OrganizationAnalysisRouterDeps = {
  env: Env;
  logger: Logger;
  claudeClientFactory?: (input: {
    apiKey: string;
    model: string;
  }) => ClaudeClient;
};

export function createOrganizationAnalysisRouter(
  deps: OrganizationAnalysisRouterDeps,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.env);
  const requireWorkspaceQuery = createRequireWorkspaceQueryMembership();
  const memberAccess = [
    requireAuth,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
  ];

  const service = createOrganizationAnalysisService({
    env: deps.env,
    logger: deps.logger,
    createClaude: deps.claudeClientFactory,
  });
  const controller = createOrganizationAnalysisController(service);

  router.post("/start", ...memberAccess, controller.start);
  router.get("/jobs", ...memberAccess, controller.listJobs);
  router.get("/jobs/:jobId", ...memberAccess, controller.getJob);
  router.get("/jobs/:jobId/findings", ...memberAccess, controller.listFindings);
  router.get("/findings/:findingId", ...memberAccess, controller.getFinding);

  return router;
}