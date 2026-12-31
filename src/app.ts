import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Logger } from "pino";
import type { Env } from "./config/env.js";
import {
  getDatabaseStatus,
  type DatabaseConnectionState,
} from "./database/mongoose.js";
import { createErrorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import type { GoogleOAuthClient } from "./modules/auth/google-oauth.client.js";
import { createWorkspaceRouter } from "./routes/workspace.routes.js";
import { createSalesforceRouter } from "./routes/salesforce.routes.js";
import {
  buildAllowedFrontendOrigins,
  createOriginValidationMiddleware,
} from "./middleware/csrf-origin.js";
import {
  createLoginRateLimit,
  createPasswordResetRateLimit,
  createRegisterRateLimit,
  createSalesforceConnectRateLimit,
} from "./middleware/rate-limit.js";
import type { SalesforceOAuthClient } from "./modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceMetadataRouter } from "./routes/salesforce-metadata.routes.js";
import type { SalesforceRestClient } from "./modules/salesforce/metadata/salesforce-rest.client.js";
import type { SalesforceToolingClient } from "./modules/salesforce/metadata/salesforce-tooling.client.js";
import type { SalesforceMetadataApiClient } from "./modules/salesforce/metadata/salesforce-metadata-api.client.js";
import type { SalesforceSecurityClient } from "./modules/salesforce/metadata/salesforce-security.client.js";
import type { SourceCodeStorage } from "./modules/salesforce/metadata/storage/source-code-storage.js";
import { createOrganizationAnalysisRouter } from "./routes/organization-analysis.routes.js";
import type { ClaudeClient } from "./modules/organization-analysis/claude.client.js";
import { createProjectRouter } from "./routes/project.routes.js";
import { createTaskRouter } from "./routes/task.routes.js";
import { createTestSuiteRouter } from "./routes/test-suite.routes.js";
import type { SalesforceDeployClientFactory } from "./modules/deployment/salesforce-deploy.client.js";
import type { ProjectDocumentStorage } from "./modules/projects/project-document-storage.js";

export type CreateAppDeps = {
  env: Env;
  logger: Logger;
  getDatabaseStatus?: () => DatabaseConnectionState;
  googleOAuthClient?: GoogleOAuthClient;
  salesforceOAuthClient?: SalesforceOAuthClient;
  salesforceRestClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceRestClient;
  salesforceToolingClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceToolingClient;
  salesforceMetadataApiClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceMetadataApiClient;
  salesforceSecurityClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceSecurityClient;
  salesforceSourceCodeStorage?: SourceCodeStorage;
  salesforceDeployClientFactory?: SalesforceDeployClientFactory;
  claudeClientFactory?: (input: {
    apiKey: string;
    model: string;
  }) => ClaudeClient;
  projectDocumentStorage?: ProjectDocumentStorage;
};

export function createApp(deps: CreateAppDeps) {
  const env = deps.env;
  const logger = deps.logger;
  const resolveDatabaseStatus = deps.getDatabaseStatus ?? getDatabaseStatus;

  const app = express();

  app.disable("x-powered-by");

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  const allowedFrontendOrigins = buildAllowedFrontendOrigins(
    env.FRONTEND_URL,
    env.NODE_ENV,
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, "");
        if (allowedFrontendOrigins.has(normalized)) {
          callback(null, origin);
          return;
        }
        // Deny without throwing — origin middleware returns 403 for mutating requests.
        callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );

  app.use(
    pinoHttp({
      logger,
      autoLogging: true,
      customLogLevel: (
        _req: IncomingMessage,
        res: ServerResponse,
        err?: Error,
      ) => {
        if (err ?? res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
      serializers: {
        req: (req: IncomingMessage) => ({
          method: req.method,
          url: req.url,
        }),
        res: (res: ServerResponse) => ({
          statusCode: res.statusCode,
        }),
      },
    }),
  );

  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use(createOriginValidationMiddleware(env));

  app.use("/api", createHealthRouter({ getDatabaseStatus: resolveDatabaseStatus }));
  app.use(
    "/api/auth",
    createAuthRouter({
      env,
      registerRateLimit: createRegisterRateLimit(env),
      loginRateLimit: createLoginRateLimit(env),
      passwordResetRateLimit: createPasswordResetRateLimit(env),
      googleOAuthClient: deps.googleOAuthClient,
    }),
  );
  app.use("/api/workspaces", createWorkspaceRouter(env));
  app.use(
    "/api/salesforce",
    createSalesforceRouter({
      env,
      logger,
      oauthClient: deps.salesforceOAuthClient,
      connectRateLimit: createSalesforceConnectRateLimit(env),
    }),
  );
  app.use(
    "/api/organization-analysis",
    createOrganizationAnalysisRouter({
      env,
      logger,
      claudeClientFactory: deps.claudeClientFactory,
    }),
  );
  app.use(
    "/api/projects",
    createProjectRouter({
      env,
      logger,
      projectDocumentStorage: deps.projectDocumentStorage,
      claudeClientFactory: deps.claudeClientFactory,
      oauthClient: deps.salesforceOAuthClient,
      deployClientFactory: deps.salesforceDeployClientFactory,
    }),
  );
  app.use(
    "/api/tasks",
    createTaskRouter({
      env,
      projectDocumentStorage: deps.projectDocumentStorage,
    }),
  );
  app.use(
    "/api/test-suites",
    createTestSuiteRouter({
      env,
      projectDocumentStorage: deps.projectDocumentStorage,
    }),
  );
  app.use(
    "/api/salesforce/metadata",
    createSalesforceMetadataRouter({
      env,
      logger,
      oauthClient: deps.salesforceOAuthClient,
      restClientFactory: deps.salesforceRestClientFactory,
      toolingClientFactory: deps.salesforceToolingClientFactory,
      metadataApiClientFactory: deps.salesforceMetadataApiClientFactory,
      securityClientFactory: deps.salesforceSecurityClientFactory,
      sourceCodeStorage: deps.salesforceSourceCodeStorage,
    }),
  );

  app.use(notFoundHandler);

  app.use(
    createErrorHandler({
      logger,
      isProduction: env.NODE_ENV === "production",
    }),
  );

  return app;
}