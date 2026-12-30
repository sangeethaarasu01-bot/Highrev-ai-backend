import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Types } from "mongoose";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-metadata.model.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { OrganizationAnalysisFinding } from "../src/modules/organization-analysis/models/organization-analysis-finding.model.js";
import { OrganizationAnalysisJob } from "../src/modules/organization-analysis/models/organization-analysis-job.model.js";
import { createOrganizationAnalysisProcessor } from "../src/modules/organization-analysis/organization-analysis.processor.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, withOrigin } from "./helpers.js";
import type { ClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import { encryptField } from "../src/utils/field-encryption.js";
import { SAMPLE_ANALYSIS_RESPONSE, jsonHeaders } from "./analysis-fixtures.js";
import { OPENROUTER_CHAT_COMPLETIONS_URL } from "../src/modules/organization-analysis/openrouter.client.js";

async function waitForAnalysisJob(
  agent: request.SuperAgentTest,
  workspaceId: string,
  jobId: string,
  expectedStatus: string,
) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const response = await agent
      .get(`/api/organization-analysis/jobs/${jobId}`)
      .query({ workspaceId });
    if (response.body.data.job.status === expectedStatus) {
      return response.body.data.job;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Analysis job ${jobId} did not reach status ${expectedStatus}`);
}

describe("Organization analysis", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function registerLoginCreateWorkspace(agent: request.SuperAgentTest) {
    const registered = await withOrigin(agent.post("/api/auth/register")).send({
      fullName: "Analysis User",
      email: "analysis@highrev.test",
      password: "Str0ngPass!",
    });
    if (registered.body.data?.verificationToken) {
      await withOrigin(agent.post("/api/auth/verify-email")).send({
        token: registered.body.data.verificationToken,
      });
    }
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "analysis@highrev.test",
      password: "Str0ngPass!",
    });
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Analysis Workspace",
    });
    return workspace.body.data.workspace.id as string;
  }

  function createAnalysisApp(mockClaude?: ClaudeClient) {
    resetEnvCache();
    const claude: ClaudeClient =
      mockClaude ??
      ({
        async analyzeOrganizationMetadata() {
          return {
            analysisStatus: "incomplete",
            completenessNotes: "Only object metadata snapshot was available in the test.",
            executiveSummary: "The org contains a custom Account-related object model sample.",
            riskSummary: "No critical risks identified in the provided sample metadata.",
            findings: [
              {
                title: "Custom object present",
                description: "A custom object SampleObj__c exists in extracted metadata.",
                category: "Object and Field Analysis",
                severity: "Informational",
                affectedComponent: "Custom Object",
                componentApiName: "SampleObj__c",
                evidence: "objects[].apiName = SampleObj__c with custom=true",
                technicalExplanation: "The extraction snapshot includes a custom object record.",
                recommendation: "Review object purpose and sharing model.",
                impact: "Low — informational inventory finding.",
                suggestedRemediation: "Document the object in your solution architecture.",
              },
            ],
          };
        },
        async completeJson() {
          throw new Error("completeJson should not be called");
        },
      } satisfies ClaudeClient);

    return createTestApp(() => "connected", {
      envOverrides: { ANTHROPIC_API_KEY: "test-anthropic-key" },
      claudeClientFactory: () => claude,
    });
  }

  async function seedObjectSnapshot(
    workspaceId: string,
    connectionId: Types.ObjectId,
    userId: Types.ObjectId,
  ) {
    const extractionJob = await MetadataExtractionJob.create({
      workspaceId,
      salesforceConnectionId: connectionId,
      createdBy: userId,
      jobType: "object_metadata",
      status: "completed",
    });
    const snapshot = await SalesforceMetadataSnapshot.create({
      workspaceId,
      salesforceConnectionId: connectionId,
      extractionJobId: extractionJob._id,
      version: 1,
      snapshotKind: "object_metadata",
      status: "completed",
      salesforceApiVersion: "59.0",
      objectCount: 1,
      startedAt: new Date(),
      completedAt: new Date(),
    });
    await SalesforceObjectMetadata.create({
      workspaceId,
      salesforceConnectionId: connectionId,
      extractionJobId: extractionJob._id,
      snapshotId: snapshot._id,
      apiName: "SampleObj__c",
      label: "Sample Object",
      custom: true,
      queryable: true,
      searchable: true,
      createable: true,
      updateable: true,
      deletable: true,
      retrieveable: true,
    });
    return snapshot;
  }

  it("runs analysis using extracted metadata and persists validated findings", async () => {
    const app = createAnalysisApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: me.body.data.user.id,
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

    await seedObjectSnapshot(
      workspaceId,
      connection._id,
      new Types.ObjectId(me.body.data.user.id),
    );

    const start = await withOrigin(
      agent.post("/api/organization-analysis/start").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });

    expect(start.status).toBe(202);
    const job = await waitForAnalysisJob(
      agent,
      workspaceId,
      start.body.data.job.id,
      "completed",
    );
    expect(job.findingCount).toBe(1);
    expect(job.analysisStatus).toBe("incomplete");
    expect(job.modelId).toBe("claude-sonnet-4-20250514");

    const findings = await OrganizationAnalysisFinding.find({
      analysisJobId: job.id,
    });
    expect(findings[0]?.componentApiName).toBe("SampleObj__c");

    const list = await agent
      .get(`/api/organization-analysis/jobs/${job.id}/findings`)
      .query({ workspaceId, severity: "Informational" });
    expect(list.body.data.findings).toHaveLength(1);

    const payload = JSON.stringify(list.body);
    expect(payload).not.toContain("mock-access-token");
    expect(payload).not.toContain("ANTHROPIC");
  });

  it("returns the same in-flight job when analysis is already pending", async () => {
    const app = createAnalysisApp();
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: me.body.data.user.id,
      salesforceOrgId: "00DMOCKORG000002",
      salesforceUserId: "005MOCKUSER00002",
      organizationName: "Mock Org 2",
      username: "mock2.user@example.com",
      email: "mock2.user@example.com",
      instanceUrl: "https://example.my.salesforce.com",
      accessTokenEncrypted: encryptField("mock-access-token", key),
      refreshTokenEncrypted: encryptField("mock-refresh-token", key),
      connectionStatus: "active",
      environment: "production",
      lastConnectedAt: new Date(),
    });

    await seedObjectSnapshot(
      workspaceId,
      connection._id,
      new Types.ObjectId(me.body.data.user.id),
    );

    const first = await withOrigin(
      agent.post("/api/organization-analysis/start").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const second = await withOrigin(
      agent.post("/api/organization-analysis/start").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    expect(second.body.data.job.id).toBe(first.body.data.job.id);
  });

  it("blocks cross-workspace analysis job access", async () => {
    const app = createAnalysisApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    const workspaceA = await registerLoginCreateWorkspace(agentA);

    await withOrigin(agentB.post("/api/auth/register")).send({
      fullName: "Other Analysis User",
      email: "otheranalysis@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agentB.post("/api/auth/login")).send({
      email: "otheranalysis@highrev.test",
      password: "Str0ngPass!",
    });

    const response = await agentB
      .get("/api/organization-analysis/jobs")
      .query({ workspaceId: workspaceA });
    expect(response.status).toBe(403);
  });

  it("runs analysis through OpenRouter when AI_PROVIDER=openrouter", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(OPENROUTER_CHAT_COMPLETIONS_URL);
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("test-openrouter-model");
      expect(body.messages[0].role).toBe("system");
      expect(body.messages[1].content).toContain("SampleObj__c");
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe("Bearer test-openrouter-key");
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          choices: [
            { message: { content: JSON.stringify(SAMPLE_ANALYSIS_RESPONSE) } },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    resetEnvCache();
    const app = createTestApp(() => "connected", {
      envOverrides: {
        AI_PROVIDER: "openrouter",
        OPENROUTER_API_KEY: "test-openrouter-key",
        OPENROUTER_MODEL: "test-openrouter-model",
      },
    });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: me.body.data.user.id,
      salesforceOrgId: "00DMOCKORG000003",
      salesforceUserId: "005MOCKUSER00003",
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
    await seedObjectSnapshot(
      workspaceId,
      connection._id,
      new Types.ObjectId(me.body.data.user.id),
    );

    const start = await withOrigin(
      agent.post("/api/organization-analysis/start").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    expect(start.status).toBe(202);
    const job = await waitForAnalysisJob(
      agent,
      workspaceId,
      start.body.data.job.id,
      "completed",
    );
    expect(job.modelId).toBe("test-openrouter-model");
    expect(job.findingCount).toBe(1);
    const findings = await OrganizationAnalysisFinding.find({
      analysisJobId: job.id,
    });
    expect(findings[0]?.componentApiName).toBe("SampleObj__c");
    expect(fetchMock).toHaveBeenCalled();
    expect(JSON.stringify(job)).not.toContain("test-openrouter-key");
  });

  it("keeps Anthropic compatible when AI_PROVIDER=anthropic", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("claude-sonnet-4-20250514");
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          content: [
            { type: "text", text: JSON.stringify(SAMPLE_ANALYSIS_RESPONSE) },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    resetEnvCache();
    const app = createTestApp(() => "connected", {
      envOverrides: {
        AI_PROVIDER: "anthropic",
        ANTHROPIC_API_KEY: "test-anthropic-key",
        ANTHROPIC_MODEL: "claude-sonnet-4-20250514",
      },
    });
    const agent = request.agent(app);
    const workspaceId = await registerLoginCreateWorkspace(agent);
    const me = await agent.get("/api/auth/me");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: me.body.data.user.id,
      salesforceOrgId: "00DMOCKORG000004",
      salesforceUserId: "005MOCKUSER00004",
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
    await seedObjectSnapshot(
      workspaceId,
      connection._id,
      new Types.ObjectId(me.body.data.user.id),
    );

    const start = await withOrigin(
      agent.post("/api/organization-analysis/start").query({ workspaceId }),
    ).send({
      workspaceId,
      salesforceConnectionId: connection._id.toString(),
    });
    const job = await waitForAnalysisJob(
      agent,
      workspaceId,
      start.body.data.job.id,
      "completed",
    );
    expect(job.modelId).toBe("claude-sonnet-4-20250514");
    expect(job.findingCount).toBe(1);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("marks the job failed when OpenRouter credentials are missing at runtime", async () => {
    const env = parseEnv({
      ...process.env,
      AI_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "test-openrouter-key",
      OPENROUTER_MODEL: "test-openrouter-model",
    });
    const processor = createOrganizationAnalysisProcessor({
      env: { ...env, OPENROUTER_API_KEY: undefined },
    });
    const job = await OrganizationAnalysisJob.create({
      workspaceId: new Types.ObjectId(),
      salesforceConnectionId: new Types.ObjectId(),
      createdBy: new Types.ObjectId(),
      status: "pending",
    });
    await processor.run(job._id.toString());
    const after = await OrganizationAnalysisJob.findById(job._id).lean();
    expect(after?.status).toBe("failed");
    expect(after?.errorCode).toBe("OPENROUTER_NOT_CONFIGURED");
  });
});