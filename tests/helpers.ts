import type { DatabaseConnectionState } from "../src/database/mongoose.js";
import { parseEnv, resetEnvCache, type Env } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import type { SalesforceDeployClientFactory } from "../src/modules/deployment/salesforce-deploy.client.js";
import { createLogger } from "../src/utils/logger.js";
import type { Express } from "express";
import type request from "supertest";
import type { GoogleOAuthClient } from "../src/modules/auth/google-oauth.client.js";
import type { SalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import type { SalesforceRestClient } from "../src/modules/salesforce/metadata/salesforce-rest.client.js";
import type { SalesforceToolingClient } from "../src/modules/salesforce/metadata/salesforce-tooling.client.js";
import type { SourceCodeStorage } from "../src/modules/salesforce/metadata/storage/source-code-storage.js";
import type { SalesforceMetadataApiClient } from "../src/modules/salesforce/metadata/salesforce-metadata-api.client.js";
import type { SalesforceSecurityClient } from "../src/modules/salesforce/metadata/salesforce-security.client.js";
import type { ClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import type { ProjectDocumentStorage } from "../src/modules/projects/project-document-storage.js";
import { createMockSalesforceMetadataApiClient } from "./salesforce-metadata-mock-api.js";

export const FRONTEND_ORIGIN = "http://localhost:3000";

type CreateTestAppOptions = {
  envOverrides?: Record<string, string | undefined>;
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
  salesforceSourceCodeStorage?: SourceCodeStorage;
  salesforceDeployClientFactory?: SalesforceDeployClientFactory;
  salesforceMetadataApiClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceMetadataApiClient;
  salesforceSecurityClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceSecurityClient;
  claudeClientFactory?: (input: {
    apiKey: string;
    model: string;
  }) => ClaudeClient;
  projectDocumentStorage?: ProjectDocumentStorage;
};

export function createTestApp(
  getDatabaseStatus: () => DatabaseConnectionState = () => "connected",
  options?: CreateTestAppOptions | Record<string, string | undefined>,
): Express {
  resetEnvCache();
  const normalized: CreateTestAppOptions = (() => {
    if (!options) {
      return {};
    }
    if (
      "envOverrides" in options ||
      "googleOAuthClient" in options ||
      "salesforceOAuthClient" in options ||
      "salesforceRestClientFactory" in options ||
      "salesforceToolingClientFactory" in options ||
      "salesforceSourceCodeStorage" in options ||
      "salesforceDeployClientFactory" in options ||
      "salesforceMetadataApiClientFactory" in options ||
      "salesforceSecurityClientFactory" in options ||
      "claudeClientFactory" in options ||
      "projectDocumentStorage" in options
    ) {
      return options;
    }
    return { envOverrides: options };
  })();
  const env: Env = parseEnv({ ...process.env, ...normalized.envOverrides });
  const logger = createLogger("silent");
  return createApp({
    env,
    logger,
    getDatabaseStatus,
    googleOAuthClient: normalized.googleOAuthClient,
    salesforceOAuthClient: normalized.salesforceOAuthClient,
    salesforceRestClientFactory: normalized.salesforceRestClientFactory,
    salesforceToolingClientFactory: normalized.salesforceToolingClientFactory,
    salesforceSourceCodeStorage: normalized.salesforceSourceCodeStorage,
    salesforceMetadataApiClientFactory:
      normalized.salesforceMetadataApiClientFactory ??
      (() => createMockSalesforceMetadataApiClient()),
    salesforceSecurityClientFactory: normalized.salesforceSecurityClientFactory,
    salesforceDeployClientFactory:
      normalized.salesforceDeployClientFactory ??
      (() => {
        throw new Error("Salesforce deployment is not mocked in this test");
      }),
    claudeClientFactory: normalized.claudeClientFactory,
    projectDocumentStorage: normalized.projectDocumentStorage,
  });
}

export function withOrigin<T extends { set: (k: string, v: string) => T }>(
  request: T,
): T {
  return request.set("Origin", FRONTEND_ORIGIN);
}

export async function verifyRegisteredUserFromResponse(
  agent: request.SuperAgentTest,
  registerResponse: { body: { data?: { verificationToken?: string } } },
): Promise<void> {
  const token = registerResponse.body.data?.verificationToken;
  if (token) {
    await withOrigin(agent.post("/api/auth/verify-email")).send({ token });
  }
}

export async function registerAndLogin(
  agent: request.SuperAgentTest,
  suffix: string,
): Promise<{ fullName: string; email: string; password: string }> {
  const payload = {
    fullName: `User ${suffix}`,
    email: `user-${suffix}@highrev.test`,
    password: "Str0ngPass!",
  };
  const registered = await withOrigin(agent.post("/api/auth/register")).send(payload);
  await verifyRegisteredUserFromResponse(agent, registered);
  await withOrigin(agent.post("/api/auth/login")).send({
    email: payload.email,
    password: payload.password,
  });
  return payload;
}