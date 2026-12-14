import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceApexClassMetadata } from "../src/modules/salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "../src/modules/salesforce/metadata/models/salesforce-apex-trigger-metadata.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, withOrigin } from "./helpers.js";
import { createMockSalesforceOAuthClient } from "./salesforce-mock-client.js";
import { createMockSalesforceRestClient } from "./salesforce-metadata-mock-rest.js";
import { createMockSalesforceToolingClient } from "./salesforce-metadata-mock-tooling.js";
import { encryptField } from "../src/utils/field-encryption.js";
import type { SourceCodeStorage } from "../src/modules/salesforce/metadata/storage/source-code-storage.js";
import { createMongoSourceCodeStorage } from "../src/modules/salesforce/metadata/storage/source-code-storage.js";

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

describe("Salesforce Apex metadata extraction", () => {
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
      fullName: "Apex User",
      email: "apex@highrev.test",
      password: "Str0ngPass!",
    });
    if (registered.body.data?.verificationToken) {
      await withOrigin(agent.post("/api/auth/verify-email")).send({
        token: registered.body.data.verificationToken,
      });
    }
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "apex@highrev.test",
      password: "Str0ngPass!",
    });
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Apex Workspace",
    });
    return workspace.body.data.workspace.id as string;
  }

  async function createConnection(workspaceId: string, userId: string) {
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    return SalesforceConnection.create({
      workspaceId,
      connectedBy: userId,
      salesforceOrgId: "00DMOCKORG000001",
      salesforceUserId: "005MOCKUSER00001",
      organizationName: "Mock Salesforce Org",
      username: "mock.user@example.com",
      email: "mock.user@example.com",
      instanceUrl: "https://example.my.salesforce.com",
      accessTokenEncrypted: encryptField("mock-access-token", key),
      refreshTokenEncrypted: encryptField("mock-refresh-token", key),
      connectionStatus: "active",
      environment: "production",
      lastConnectedAt: new Date(),
    });
  }

  function createApexApp(
    toolingState?: Parameters<typeof createMockSalesforceToolingClient>[0],
    extras?: {
      envOverrides?: Record<string, string | undefined>;
      salesforceSourceCodeStorage?: SourceCodeStorage;
    },
  ) {
    resetEnvCache();
    const env = parseEnv({ ...process.env, ...extras?.envOverrides });
    const sharedToolingState = { ...toolingState };
    return createTestApp(() => "connected", {
      envOverrides: extras?.envOverrides,
      salesforceOAuthClient: createMockSalesforceOAuthClient(env),
      salesforceRestClientFactory: () => createMockSalesforceRestClient(),
      salesforceToolingClientFactory: () =>
        createMockSalesforceToolingClient(sharedToolingState),
      salesforceSourceCodeStorage: extras?.salesforceSourceCodeStorage,
    });
  }

  it("extracts Apex classes and triggers with source codes into a versioned snapshot", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });

    expect(extract.status).toBe(202);
    expect(extract.body.data.job.jobType).toBe("apex_metadata");
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    expect(job.apexClassCount).toBe(3);
    expect(job.apexTriggerCount).toBe(2);

    const snapshot = await SalesforceMetadataSnapshot.findById(job.snapshotId);
    expect(snapshot?.snapshotKind).toBe("apex_metadata");
    expect(snapshot?.status).toBe("completed");

    const managed = await SalesforceApexClassMetadata.findOne({
      snapshotId: job.snapshotId,
      name: "ManagedHidden",
    });
    expect(managed?.namespacePrefix).toBe("ns");
    expect(managed?.sourceCodeAvailable).toBe(false);

    const triggers = await SalesforceApexTriggerMetadata.find({
      snapshotId: job.snapshotId,
      relatedObject: "Account",
    });
    expect(triggers).toHaveLength(1);
    expect(triggers[0]?.triggerEvents).toEqual(["before insert", "after update"]);
  });

  it("retrieves class source on a dedicated authorized endpoint", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const listed = await agent
      .get("/api/salesforce/metadata/apex/classes")
      .query({ workspaceId, snapshotId: job.snapshotId });
    const apexClass = listed.body.data.classes.find(
      (item: { name: string }) => item.name === "AccountService",
    );
    expect(apexClass.sourceCodeAvailable).toBe(true);
    expect(apexClass.sourceCodeStorageReference).toBeUndefined();

    const source = await agent
      .get(`/api/salesforce/metadata/apex/classes/${apexClass.id}/source`)
      .query({ workspaceId });
    expect(source.status).toBe(200);
    expect(source.body.data.source.sourceCode).toContain("AccountService");
    expect(source.body.data.source.sourceCodeHash).toHaveLength(64);
  });

  it("filters Apex lists by namespace and related object", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const namespaced = await agent
      .get("/api/salesforce/metadata/apex/classes")
      .query({ workspaceId, snapshotId: job.snapshotId, namespacePrefix: "ns" });
    expect(namespaced.body.data.classes).toHaveLength(1);

    const accountTriggers = await agent
      .get("/api/salesforce/metadata/apex/triggers")
      .query({
        workspaceId,
        snapshotId: job.snapshotId,
        relatedObject: "Account",
      });
    expect(accountTriggers.body.data.triggers).toHaveLength(1);
  });

  it("marks oversized source bodies as unavailable without discarding metadata", async () => {
    const app = createApexApp(undefined, {
      envOverrides: { SALESFORCE_APEX_MAX_SOURCE_BYTES: "50" },
    });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const large = await SalesforceApexClassMetadata.findOne({
      snapshotId: job.snapshotId,
      name: "LargeClass",
    });
    expect(large?.sourceCodeAvailable).toBe(false);
    expect(large?.sourceCodeLength).toBeGreaterThan(50);
  });

  it("fails the job when Salesforce returns no Apex components", async () => {
    const app = createApexApp({ emptyApex: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "failed");
    expect(job.errorMessage).toContain("No Apex");
  });

  it("records partial failures when persisting source code fails", async () => {
    const failingStorage: SourceCodeStorage = {
      async store(input) {
        if (input.salesforceId === "01pMOCKCLASS0001") {
          throw new Error("storage down");
        }
        return createMongoSourceCodeStorage().store(input);
      },
      async read(reference) {
        return createMongoSourceCodeStorage().read(reference);
      },
    };

    const app = createApexApp(undefined, { salesforceSourceCodeStorage: failingStorage });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    expect(job.partialFailure).toBe(true);
    expect(job.failedComponentCount).toBeGreaterThanOrEqual(1);
    const snapshot = await SalesforceMetadataSnapshot.findById(job.snapshotId);
    expect(snapshot?.status).toBe("failed_partial");
  });

  it("refreshes expired access tokens before Apex extraction", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);
    connection.tokenExpiresAt = new Date(Date.now() - 60_000);
    await connection.save();

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");
    expect(job.apexClassCount).toBeGreaterThan(0);
  });

  it("retries Tooling API calls after a 401 response", async () => {
    const app = createApexApp({ unauthorizedOnce: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");
    expect(job.apexClassCount).toBeGreaterThan(0);
  });

  it("prevents duplicate Apex records within the same snapshot", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const duplicates = await SalesforceApexClassMetadata.aggregate([
      { $match: { snapshotId: job.snapshotId } },
      {
        $group: {
          _id: { snapshotId: "$snapshotId", salesforceId: "$salesforceId" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]);
    expect(duplicates).toHaveLength(0);
  });

  it("blocks cross-workspace Apex metadata access", async () => {
    const app = createApexApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    const workspaceA = await registerLoginCreateWorkspace(agentA);

    await withOrigin(agentB.post("/api/auth/register")).send({
      fullName: "Other Apex User",
      email: "otherapex@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agentB.post("/api/auth/login")).send({
      email: "otherapex@highrev.test",
      password: "Str0ngPass!",
    });

    const response = await agentB
      .get("/api/salesforce/metadata/apex/classes")
      .query({ workspaceId: workspaceA });
    expect(response.status).toBe(403);
  });

  it("does not expose Salesforce tokens or internal storage paths in Apex API responses", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const response = await agent
      .get("/api/salesforce/metadata/apex/classes")
      .query({ workspaceId, salesforceConnectionId: connection._id.toString() });

    const payload = JSON.stringify(response.body);
    expect(payload).not.toContain("mock-access-token");
    expect(payload).not.toContain("mongo:");
    expect(payload).not.toContain("accessTokenEncrypted");
  });

  it("does not break parallel object metadata extraction routing", async () => {
    const app = createApexApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const objectExtract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const objectJob = await waitForJob(
      agent,
      workspaceId,
      objectExtract.body.data.job.id,
      "completed",
    );
    expect(objectJob.jobType).toBe("object_metadata");
    expect(objectJob.objectCount).toBeGreaterThan(0);
  });
});