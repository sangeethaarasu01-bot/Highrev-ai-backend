import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceLwcBundleMetadata } from "../src/modules/salesforce/metadata/models/salesforce-lwc-bundle-metadata.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { createTestApp, withOrigin } from "./helpers.js";
import { createMockSalesforceOAuthClient } from "./salesforce-mock-client.js";
import { createMockSalesforceRestClient } from "./salesforce-metadata-mock-rest.js";
import { createMockSalesforceToolingClient } from "./salesforce-metadata-mock-tooling.js";
import { encryptField } from "../src/utils/field-encryption.js";

async function waitForJob(
  agent: request.SuperAgentTest,
  workspaceId: string,
  jobId: string,
  expectedStatus: string,
) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const response = await agent
      .get(`/api/salesforce/metadata/jobs/${jobId}`)
      .query({ workspaceId });
    if (response.body.data.job.status === expectedStatus) {
      return response.body.data.job;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Job ${jobId} did not reach status ${expectedStatus}`);
}

describe("Salesforce LWC metadata extraction", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  async function registerLoginCreateWorkspace(agent: request.SuperAgentTest) {
    const registered = await withOrigin(agent.post("/api/auth/register")).send({
      fullName: "LWC User",
      email: "lwc@highrev.test",
      password: "Str0ngPass!",
    });
    if (registered.body.data?.verificationToken) {
      await withOrigin(agent.post("/api/auth/verify-email")).send({
        token: registered.body.data.verificationToken,
      });
    }
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "lwc@highrev.test",
      password: "Str0ngPass!",
    });
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "LWC Workspace",
    });
    return workspace.body.data.workspace.id as string;
  }

  it("extracts LWC bundles and resources", async () => {
    resetEnvCache();
    const env = parseEnv(process.env);
    const app = createTestApp(() => "connected", {
      salesforceOAuthClient: createMockSalesforceOAuthClient(env),
      salesforceRestClientFactory: () => createMockSalesforceRestClient(),
      salesforceToolingClientFactory: () => createMockSalesforceToolingClient(),
    });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const userId = me.body.data.user.id as string;
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: userId,
      salesforceOrgId: "00DMOCKORG000002",
      salesforceUserId: "005MOCKUSER00002",
      organizationName: "Mock Org",
      username: "lwc@example.com",
      email: "lwc@example.com",
      instanceUrl: "https://example.my.salesforce.com",
      accessTokenEncrypted: encryptField("mock-access-token", key),
      refreshTokenEncrypted: encryptField("mock-refresh-token", key),
      connectionStatus: "active",
      environment: "sandbox",
      lastConnectedAt: new Date(),
    });

    const queued = await withOrigin(
      agent.post("/api/salesforce/metadata/lwc/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    expect(queued.status).toBe(202);
    const job = await waitForJob(
      agent,
      workspaceId,
      queued.body.data.job.id,
      "completed",
    );
    expect(job.lwcBundleCount).toBe(1);
    expect(job.lwcResourceCount).toBe(2);

    const stored = await SalesforceLwcBundleMetadata.find({ workspaceId });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.developerName).toBe("helloWorld");
  });
});