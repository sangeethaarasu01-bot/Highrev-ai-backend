import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceFlowMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceFlowVersionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.js";
import { SalesforceFlowConnectionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-connection-metadata.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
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

describe("Salesforce Flow metadata extraction", () => {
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
      fullName: "Flow User",
      email: "flow@highrev.test",
      password: "Str0ngPass!",
    });
    if (registered.body.data?.verificationToken) {
      await withOrigin(agent.post("/api/auth/verify-email")).send({
        token: registered.body.data.verificationToken,
      });
    }
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "flow@highrev.test",
      password: "Str0ngPass!",
    });
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Flow Workspace",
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

  function createFlowApp(
    toolingState?: Parameters<typeof createMockSalesforceToolingClient>[0],
    extras?: { envOverrides?: Record<string, string | undefined> },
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
    });
  }

  it("persists more than twenty flow definition headers without treating missing versions as failures", async () => {
    const manyDefinitions = Array.from({ length: 25 }, (_, index) => ({
      DurableId: `BulkPkg__Flow_${index}`,
      ApiName: `Flow_${index}`,
      NamespacePrefix: "BulkPkg",
      Label: `Bulk Flow ${index}`,
      ProcessType: "AutoLaunchedFlow",
      IsActive: true,
    }));
    const manyEntities = manyDefinitions.map((definition, index) => ({
      Id: `300BULKENTITY${String(index).padStart(4, "0")}`,
      DeveloperName: definition.ApiName,
      NamespacePrefix: definition.NamespacePrefix ?? null,
    }));
    const app = createFlowApp({
      flowDefinitions: manyDefinitions,
      flowDefinitionEntities: manyEntities,
      flowVersions: [],
    });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    expect(job.flowCount).toBe(25);
    expect(job.flowVersionCount).toBe(0);
    expect(job.failedComponentCount).toBe(0);

    const snapshot = await SalesforceMetadataSnapshot.findById(job.snapshotId);
    expect(snapshot?.extractionCoverage?.discovered).toBe(25);
    expect(snapshot?.extractionCoverage?.persisted).toBe(25);
    expect(snapshot?.extractionCoverage?.unavailable).toBe(25);
  });

  it("extracts Flow definitions, versions, elements, and connections", async () => {
    const app = createFlowApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });

    expect(extract.status).toBe(202);
    expect(extract.body.data.job.jobType).toBe("flow_metadata");
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    expect(job.flowCount).toBe(4);
    expect(job.flowVersionCount).toBe(5);
    expect(job.flowElementCount).toBeGreaterThan(0);
    expect(job.flowConnectionCount).toBeGreaterThan(0);

    const snapshot = await SalesforceMetadataSnapshot.findById(job.snapshotId);
    expect(snapshot?.snapshotKind).toBe("flow_metadata");

    const recordFlow = await SalesforceFlowMetadata.findOne({
      snapshotId: job.snapshotId,
      apiName: "Account_After_Save",
    });
    expect(recordFlow?.processType).toBe("AutoLaunchedFlow");
    expect(recordFlow?.invokedApexClasses).toContain("AccountApexHandler");

    const screenFlow = await SalesforceFlowMetadata.findOne({
      snapshotId: job.snapshotId,
      processType: "Flow",
    });
    expect(screenFlow?.apiName).toBe("Lead_Intake");
  });

  it("retrieves flow metadata source without exposing internal storage paths", async () => {
    const app = createFlowApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const flows = await agent
      .get("/api/salesforce/metadata/flows")
      .query({ workspaceId, snapshotId: job.snapshotId });
    const flow = flows.body.data.flows.find(
      (item: { apiName: string }) => item.apiName === "Account_After_Save",
    );

    const versions = await agent
      .get(`/api/salesforce/metadata/flows/${flow.id}/versions`)
      .query({ workspaceId });
    expect(versions.body.data.versions).toHaveLength(2);

    const source = await agent
      .get(`/api/salesforce/metadata/flows/${flow.id}/source`)
      .query({ workspaceId });
    expect(source.status).toBe(200);
    expect(source.body.data.source.metadata).toContain("Account_After_Save");
    expect(JSON.stringify(source.body)).not.toContain("mongo:");
  });

  it("filters flows by process type and status", async () => {
    const app = createFlowApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const autolaunched = await agent
      .get("/api/salesforce/metadata/flows")
      .query({
        workspaceId,
        snapshotId: job.snapshotId,
        processType: "AutoLaunchedFlow",
      });
    expect(autolaunched.body.data.flows.length).toBeGreaterThanOrEqual(3);

    const inactive = await agent
      .get("/api/salesforce/metadata/flows")
      .query({
        workspaceId,
        snapshotId: job.snapshotId,
        status: "Inactive",
      });
    expect(inactive.body.data.flows).toHaveLength(1);
  });

  it("lists decision outcomes and subflow connections", async () => {
    const app = createFlowApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const flow = await SalesforceFlowMetadata.findOne({
      snapshotId: job.snapshotId,
      apiName: "Account_After_Save",
    });
    const connections = await SalesforceFlowConnectionMetadata.find({
      flowMetadataId: flow?._id,
      connectorType: "outcome",
    });
    expect(connections.some((item) => item.outcomeName === "Enterprise")).toBe(true);
  });

  it("fails when no flows are returned", async () => {
    const app = createFlowApp({ emptyFlows: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "failed");
    expect(job.errorMessage).toContain("No Flow");
  });

  it("prevents duplicate flow version records per snapshot", async () => {
    const app = createFlowApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const duplicates = await SalesforceFlowVersionMetadata.aggregate([
      { $match: { snapshotId: job.snapshotId } },
      {
        $group: {
          _id: { snapshotId: "$snapshotId", salesforceFlowId: "$salesforceFlowId" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]);
    expect(duplicates).toHaveLength(0);
  });

  it("blocks cross-workspace flow access", async () => {
    const app = createFlowApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    const workspaceA = await registerLoginCreateWorkspace(agentA);

    await withOrigin(agentB.post("/api/auth/register")).send({
      fullName: "Other Flow User",
      email: "otherflow@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agentB.post("/api/auth/login")).send({
      email: "otherflow@highrev.test",
      password: "Str0ngPass!",
    });

    const response = await agentB
      .get("/api/salesforce/metadata/flows")
      .query({ workspaceId: workspaceA });
    expect(response.status).toBe(403);
  });

  it("does not expose Salesforce tokens in flow API responses", async () => {
    const app = createFlowApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const response = await agent
      .get("/api/salesforce/metadata/flows")
      .query({ workspaceId, salesforceConnectionId: connection._id.toString() });
    const payload = JSON.stringify(response.body);
    expect(payload).not.toContain("mock-access-token");
    expect(payload).not.toContain("accessTokenEncrypted");
  });

  it("preserves Phase 5A and 5B job routing", async () => {
    const app = createFlowApp();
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

    const apexExtract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const apexJob = await waitForJob(
      agent,
      workspaceId,
      apexExtract.body.data.job.id,
      "completed",
    );
    expect(apexJob.jobType).toBe("apex_metadata");
  });
});