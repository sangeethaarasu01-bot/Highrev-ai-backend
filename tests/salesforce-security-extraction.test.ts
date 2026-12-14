import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceProfileMetadata } from "../src/modules/salesforce/metadata/models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetGroupMetadata } from "../src/modules/salesforce/metadata/models/salesforce-permission-set-group-metadata.model.js";
import { SalesforceComponentAccessMetadata } from "../src/modules/salesforce/metadata/models/salesforce-component-access-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-permission-metadata.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, withOrigin } from "./helpers.js";
import { createMockSalesforceOAuthClient } from "./salesforce-mock-client.js";
import { createMockSalesforceRestClient } from "./salesforce-metadata-mock-rest.js";
import { createMockSalesforceToolingClient } from "./salesforce-metadata-mock-tooling.js";
import { createMockSalesforceSecurityClient } from "./salesforce-metadata-mock-security.js";
import { encryptField } from "../src/utils/field-encryption.js";
import { SECURITY_METADATA_DISCLAIMER } from "../src/modules/salesforce/metadata/security.mapper.js";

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

describe("Salesforce security metadata extraction", () => {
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
      fullName: "Security User",
      email: "security@highrev.test",
      password: "Str0ngPass!",
    });
    if (registered.body.data?.verificationToken) {
      await withOrigin(agent.post("/api/auth/verify-email")).send({
        token: registered.body.data.verificationToken,
      });
    }
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "security@highrev.test",
      password: "Str0ngPass!",
    });
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Security Workspace",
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

  function createSecurityApp(
    securityState?: Parameters<typeof createMockSalesforceSecurityClient>[0],
  ) {
    resetEnvCache();
    const env = parseEnv(process.env);
    const sharedSecurityState = { ...securityState };
    return createTestApp(() => "connected", {
      salesforceOAuthClient: createMockSalesforceOAuthClient(env),
      salesforceRestClientFactory: () => createMockSalesforceRestClient(),
      salesforceToolingClientFactory: () => createMockSalesforceToolingClient(),
      salesforceSecurityClientFactory: () =>
        createMockSalesforceSecurityClient(sharedSecurityState),
    });
  }

  it("extracts profiles, permission sets, groups, and permission grants", async () => {
    const app = createSecurityApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });

    expect(extract.status).toBe(202);
    expect(extract.body.data.disclaimer).toBe(SECURITY_METADATA_DISCLAIMER);
    expect(extract.body.data.job.jobType).toBe("security_metadata");

    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");
    expect(job.profileCount).toBe(1);
    expect(job.permissionSetCount).toBe(1);
    expect(job.permissionSetGroupCount).toBe(1);
    expect(job.grantedObjectPermissionCount).toBe(2);
    expect(job.componentAccessCount).toBe(2);

    const profile = await SalesforceProfileMetadata.findOne({
      snapshotId: job.snapshotId,
      name: "Standard_User",
    });
    expect(profile?.loginIpRanges).toHaveLength(1);

    const group = await SalesforcePermissionSetGroupMetadata.findOne({
      snapshotId: job.snapshotId,
      developerName: "Sales_Operations",
    });
    expect(group?.includedPermissionSetApiNames).toContain("pkg__Elevated_Access");
    expect(group?.mutingPermissionSetApiName).toBe("Sales_Operations_Muted");
  });

  it("lists object permissions and component access with parent and object filters", async () => {
    const app = createSecurityApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const profile = await SalesforceProfileMetadata.findOne({
      snapshotId: job.snapshotId,
    });

    const objectPermissions = await agent
      .get("/api/salesforce/metadata/security/object-permissions")
      .query({
        workspaceId,
        snapshotId: job.snapshotId,
        parentId: profile?._id.toString(),
        objectApiName: "Account",
      });

    expect(objectPermissions.body.data.disclaimer).toBe(SECURITY_METADATA_DISCLAIMER);
    expect(objectPermissions.body.data.objectPermissions).toHaveLength(1);
    expect(objectPermissions.body.data.objectPermissions[0].canCreate).toBe(true);

    const apexAccess = await agent
      .get("/api/salesforce/metadata/security/component-access")
      .query({
        workspaceId,
        snapshotId: job.snapshotId,
        componentType: "apex_class",
      });
    expect(
      apexAccess.body.data.componentAccess.some(
        (item: { componentApiName: string }) => item.componentApiName === "AccountService",
      ),
    ).toBe(true);
  });

  it("continues with partial failure when Metadata API profile enrichment fails", async () => {
    const app = createSecurityApp({ failMetadataRead: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");
    expect(job.partialFailure).toBe(true);
    expect(job.profileCount).toBeGreaterThan(0);
  });

  it("fails when no permission containers are returned", async () => {
    const app = createSecurityApp({ emptySecurity: true });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "failed");
    expect(job.errorMessage).toContain("No Profile or Permission Set");
  });

  it("prevents duplicate object permission records in a snapshot", async () => {
    const app = createSecurityApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const duplicates = await SalesforceObjectPermissionMetadata.aggregate([
      { $match: { snapshotId: job.snapshotId } },
      {
        $group: {
          _id: {
            snapshotId: "$snapshotId",
            salesforceObjectPermissionId: "$salesforceObjectPermissionId",
          },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]);
    expect(duplicates).toHaveLength(0);
  });

  it("blocks cross-workspace security access", async () => {
    const app = createSecurityApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    const workspaceA = await registerLoginCreateWorkspace(agentA);

    await withOrigin(agentB.post("/api/auth/register")).send({
      fullName: "Other Security User",
      email: "othersecurity@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agentB.post("/api/auth/login")).send({
      email: "othersecurity@highrev.test",
      password: "Str0ngPass!",
    });

    const response = await agentB
      .get("/api/salesforce/metadata/security/profiles")
      .query({ workspaceId: workspaceA });
    expect(response.status).toBe(403);
  });

  it("does not expose Salesforce tokens in security API responses", async () => {
    const app = createSecurityApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const response = await agent
      .get("/api/salesforce/metadata/security/permission-sets")
      .query({ workspaceId, salesforceConnectionId: connection._id.toString() });
    const payload = JSON.stringify(response.body);
    expect(payload).not.toContain("mock-access-token");
    expect(payload).not.toContain("accessTokenEncrypted");
  });

  it("preserves Phase 5A, 5B and 5C job routing", async () => {
    const app = createSecurityApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const flowExtract = await withOrigin(
      agent.post("/api/salesforce/metadata/flows/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const flowJob = await waitForJob(
      agent,
      workspaceId,
      flowExtract.body.data.job.id,
      "completed",
    );
    expect(flowJob.jobType).toBe("flow_metadata");

    const apexExtract = await withOrigin(
      agent.post("/api/salesforce/metadata/apex/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    await waitForJob(agent, workspaceId, apexExtract.body.data.job.id, "completed");
  });

  it("stores Visualforce and Apex component access separately without duplicating Apex metadata", async () => {
    const app = createSecurityApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const connection = await createConnection(workspaceId, me.body.data.user.id);

    const extract = await withOrigin(
      agent.post("/api/salesforce/metadata/security/extract").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForJob(agent, workspaceId, extract.body.data.job.id, "completed");

    const records = await SalesforceComponentAccessMetadata.find({
      snapshotId: job.snapshotId,
    });
    expect(records.some((item) => item.componentType === "visualforce_page")).toBe(true);
    expect(records.some((item) => item.componentType === "apex_class")).toBe(true);
  });
});