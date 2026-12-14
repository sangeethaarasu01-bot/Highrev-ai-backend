import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-metadata.model.js";
import { SalesforceRelationshipMetadata } from "../src/modules/salesforce/metadata/models/salesforce-relationship-metadata.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, withOrigin } from "./helpers.js";
import { createMockSalesforceOAuthClient } from "./salesforce-mock-client.js";
import { createMockSalesforceRestClient } from "./salesforce-metadata-mock-rest.js";
import { createMockSalesforceMetadataApiClient } from "./salesforce-metadata-mock-api.js";
import { SalesforceValidationRuleMetadata } from "../src/modules/salesforce/metadata/models/salesforce-validation-rule-metadata.model.js";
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

describe("Salesforce metadata extraction", () => {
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
      fullName: "Metadata User",
      email: "metadata@highrev.test",
      password: "Str0ngPass!",
    });
    if (registered.body.data?.verificationToken) {
      await withOrigin(agent.post("/api/auth/verify-email")).send({
        token: registered.body.data.verificationToken,
      });
    }
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "metadata@highrev.test",
      password: "Str0ngPass!",
    });
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Metadata Workspace",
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

  function createMetadataApp(restState?: Parameters<typeof createMockSalesforceRestClient>[0]) {
    resetEnvCache();
    const env = parseEnv(process.env);
    return createTestApp(() => "connected", {
      salesforceOAuthClient: createMockSalesforceOAuthClient(env),
      salesforceRestClientFactory: () => createMockSalesforceRestClient(restState),
      salesforceMetadataApiClientFactory: () => createMockSalesforceMetadataApiClient(),
    });
  }

  it("extracts standard and custom objects with fields and relationships", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });

    expect(extract.status).toBe(202);
    const jobId = extract.body.data.job.id;
    const job = await waitForJob(agent, workspaceId, jobId, "completed");

    expect(job.objectCount).toBeGreaterThanOrEqual(2);
    expect(job.fieldCount).toBeGreaterThan(0);
    expect(job.relationshipCount).toBeGreaterThan(0);
    expect(job.partialFailure).toBe(true);

    const snapshot = await SalesforceMetadataSnapshot.findById(job.snapshotId);
    expect(snapshot?.status).toBe("failed_partial");

    const account = await SalesforceObjectMetadata.findOne({
      snapshotId: job.snapshotId,
      apiName: "Account",
      custom: false,
    });
    const customObject = await SalesforceObjectMetadata.findOne({
      snapshotId: job.snapshotId,
      apiName: "Invoice__c",
      custom: true,
    });
    expect(account).toBeTruthy();
    expect(customObject).toBeTruthy();

    const objectSearch = await agent.get("/api/salesforce/metadata/objects").query({
      workspaceId,
      snapshotId: job.snapshotId,
      search: "acc",
    });
    expect(objectSearch.status).toBe(200);
    expect(
      objectSearch.body.data.objects.some(
        (row: { apiName: string }) => row.apiName === "Account",
      ),
    ).toBe(true);

    const fieldSearch = await agent
      .get(`/api/salesforce/metadata/objects/${account!._id.toString()}/fields`)
      .query({
        workspaceId,
        search: "Owner",
      });
    expect(fieldSearch.status).toBe(200);
    expect(fieldSearch.body.data.fields).toHaveLength(1);
    expect(fieldSearch.body.data.fields[0].apiName).toBe("OwnerId");

    const relationships = await SalesforceRelationshipMetadata.find({
      snapshotId: job.snapshotId,
    });
    expect(
      relationships.some(
        (item) =>
          item.relationshipType === "master_detail" &&
          item.sourceField === "ParentId",
      ),
    ).toBe(true);
    expect(
      relationships.some(
        (item) =>
          item.relationshipType === "lookup" && item.sourceField === "OwnerId",
      ),
    ).toBe(true);
  });

  it("creates versioned snapshots without overwriting prior snapshots", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    for (let run = 0; run < 2; run += 1) {
      const extract = await withOrigin(
        agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
      ).send({
        workspaceId,
        salesforceConnectionId: connection._id.toString(),
      });
      await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");
    }

    const snapshots = await SalesforceMetadataSnapshot.find({
      salesforceConnectionId: connection._id,
    }).sort({ version: 1 });
    expect(snapshots).toHaveLength(2);
    expect(snapshots[0]?.version).toBe(1);
    expect(snapshots[1]?.version).toBe(2);
  });

  it("handles Salesforce API global failures", async () => {
    const app = createMetadataApp({ failGlobalDescribe: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(
      agent,
      workspaceId,
      extract.body.data.job.id,
      "failed",
    );
    expect(job.errorMessage).toContain("Global describe failed");
  });

  it("refreshes expired access tokens before extraction", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);
    connection.tokenExpiresAt = new Date(Date.now() - 60_000);
    await connection.save();

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(
      agent,
      workspaceId,
      extract.body.data.job.id,
      "completed",
    );
    expect(job.objectCount).toBeGreaterThan(0);

    const refreshed = await SalesforceConnection.findById(connection._id).select(
      "+accessTokenEncrypted",
    );
    expect(refreshed?.connectionStatus).toBe("active");
  });

  it("supports metadata query pagination", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(
      agent,
      workspaceId,
      extract.body.data.job.id,
      "completed",
    );

    const page = await agent
      .get("/api/salesforce/metadata/objects")
      .query({
        workspaceId,
        snapshotId: job.snapshotId,
        page: 1,
        limit: 1,
      });

    expect(page.status).toBe(200);
    expect(page.body.data.objects).toHaveLength(1);
    expect(page.body.data.pagination.total).toBeGreaterThan(1);
  });

  it("retries failed metadata extraction jobs", async () => {
    const app = createMetadataApp({ failGlobalDescribe: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const failedJob = await waitForJob(
      agent,
      workspaceId,
      extract.body.data.job.id,
      "failed",
    );

    const successApp = createMetadataApp();
    const successAgent = request.agent(successApp);
    await withOrigin(successAgent.post("/api/auth/login")).send({
      email: "metadata@highrev.test",
      password: "Str0ngPass!",
    });

    const retry = await withOrigin(
      successAgent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
      retryFailedJobId: failedJob.id,
    });

    const retriedJob = await waitForJob(
      successAgent,
      workspaceId,
      retry.body.data.job.id,
      "completed",
    );
    expect(retriedJob.retryCount).toBe(1);
  });

  it("prevents duplicate metadata records within the same snapshot", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(
      agent,
      workspaceId,
      extract.body.data.job.id,
      "completed",
    );

    const duplicates = await SalesforceObjectMetadata.aggregate([
      {
        $match: { snapshotId: job.snapshotId },
      },
      {
        $group: {
          _id: { snapshotId: "$snapshotId", apiName: "$apiName" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]);
    expect(duplicates).toHaveLength(0);
  });

  it("extracts validation rules and lists them for a snapshot", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    expect(job.validationRuleCount).toBeGreaterThanOrEqual(1);

    const stored = await SalesforceValidationRuleMetadata.findOne({
      snapshotId: job.snapshotId,
      apiName: "Require_Phone",
    });
    expect(stored?.objectApiName).toBe("Account");

    const list = await agent.get("/api/salesforce/metadata/validation-rules").query({
      workspaceId,
      snapshotId: job.snapshotId,
    });
    expect(list.status).toBe(200);
    expect(list.body.data.validationRules.length).toBeGreaterThanOrEqual(1);
  });

  it("blocks cross-workspace validation rule metadata access", async () => {
    const app = createMetadataApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    const workspaceA = await registerLoginCreateWorkspace(agentA);
    const me = await agentA.get("/api/auth/me");
    const connection = await createConnection(workspaceA, me.body.data.user.id);

    const extract = await withOrigin(
      agentA.post("/api/salesforce/metadata/extract").query({ workspaceId: workspaceA }),
    ).send({
      workspaceId: workspaceA,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agentA, workspaceA, extract.body.data.job.id, "completed");

    await withOrigin(agentB.post("/api/auth/register")).send({
      fullName: "Explorer Other",
      email: "explorer@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agentB.post("/api/auth/login")).send({
      email: "explorer@highrev.test",
      password: "Str0ngPass!",
    });

    const response = await agentB
      .get("/api/salesforce/metadata/validation-rules")
      .query({ workspaceId: workspaceA, snapshotId: job.snapshotId });

    expect(response.status).toBe(403);
  });

  it("blocks cross-workspace metadata access", async () => {
    const app = createMetadataApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    const workspaceA = await registerLoginCreateWorkspace(agentA);

    await withOrigin(agentB.post("/api/auth/register")).send({
      fullName: "Other User",
      email: "other@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agentB.post("/api/auth/login")).send({
      email: "other@highrev.test",
      password: "Str0ngPass!",
    });

    const response = await agentB
      .get("/api/salesforce/metadata/jobs")
      .query({ workspaceId: workspaceA });

    expect(response.status).toBe(403);
  });

  it("does not expose Salesforce tokens in metadata responses", async () => {
    const app = createMetadataApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const response = await agent
      .get("/api/salesforce/metadata/objects")
      .query({ workspaceId, salesforceConnectionId: connection._id.toString() });

    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain("mock-access-token");
    expect(JSON.stringify(response.body)).not.toContain("accessTokenEncrypted");
  });
});