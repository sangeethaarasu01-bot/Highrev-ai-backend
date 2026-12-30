import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Types } from "mongoose";
import type { ClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "../src/modules/salesforce/metadata/models/salesforce-field-metadata.model.js";
import { SalesforceApexClassMetadata } from "../src/modules/salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { ProjectTechnicalDesign } from "../src/modules/project-analysis/models/project-technical-design.model.js";
import { ProjectTechnicalDesignVersion } from "../src/modules/project-analysis/models/project-technical-design-version.model.js";
import { createMemoryProjectDocumentStorage } from "../src/modules/projects/project-document-storage.js";
import { encryptField } from "../src/utils/field-encryption.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";
import { txtBuffer } from "./document-fixtures.js";

const SAMPLE_ANALYSIS = {
  businessRequirements: [
    {
      id: "BR-001",
      title: "Subscription billing",
      description: "The business needs subscription billing for CPQ.",
      source: "brief.txt",
    },
  ],
  functionalRequirements: [
    {
      id: "FR-001",
      title: "Create subscription quotes",
      description: "Users can create quotes for subscription products.",
      source: "brief.txt",
    },
  ],
  nonFunctionalRequirements: [],
  businessRules: [],
  userRoles: ["Sales Rep"],
  salesforceObjects: [{ objectApiName: "Quote", fields: ["BillingFrequency__c"] }],
  integrations: [],
  technicalConstraints: [],
  missingInformation: ["Pricing catalog was not provided."],
  clarificationQuestions: [],
  assumptions: ["Only CPQ is in scope."],
};

const SAMPLE_STORIES = {
  stories: [
    {
      storyId: "US-001",
      title: "Create a subscription quote",
      description: "Allow sales reps to create a CPQ subscription quote.",
      userRole: "Sales Rep",
      statement:
        "As a Sales Rep, I want to create a subscription quote, so that I can sell recurring products.",
      acceptanceCriteria: [
        "A sales rep can start a quote from a subscription product.",
        "The quote stores the selected billing frequency.",
      ],
      priority: "High",
      relatedRequirements: ["FR-001"],
      dependencies: [],
      salesforceComponents: ["Quote"],
      assumptions: [],
    },
  ],
};

function sampleDesign(overrides?: Record<string, unknown>) {
  return {
    storyId: "US-001",
    storyTitle: "Create a subscription quote",
    storyDescription: "Allow sales reps to create a CPQ subscription quote.",
    acceptanceCriteria: [
      "A sales rep can start a quote from a subscription product.",
      "The quote stores the selected billing frequency.",
    ],
    components: [
      {
        componentType: "standard_object",
        apiName: "Quote",
        existence: "existing",
        reusable: true,
        rationale: "Quote already exists in the org.",
      },
      {
        componentType: "custom_object",
        apiName: "FakeObj__c",
        existence: "existing",
        reusable: true,
        rationale: "Incorrect existing claim.",
      },
      {
        componentType: "new_field",
        apiName: "BillingFrequency__c",
        parentObjectApiName: "Quote",
        existence: "proposed",
        reusable: false,
        rationale: "Store billing frequency.",
      },
      {
        componentType: "apex_class",
        apiName: "QuoteCpqService",
        existence: "proposed",
        reusable: false,
        rationale: "Service class for quote creation.",
      },
    ],
    reusableComponents: ["Quote"],
    implementationApproach: {
      summary: "Reuse Quote and confirm billing frequency storage.",
      whatNeedsToBeImplemented: "Sales reps create subscription quotes on Quote.",
      componentsInvolved: ["Quote", "BillingFrequency__c"],
      whyEachComponentIsRequired: ["Quote is the CPQ header."],
      dependencies: ["CPQ package"],
      executionSequence: ["Confirm Quote fields", "Configure security"],
      technicalConsiderations: ["Do not generate Apex in this phase."],
      securityConsiderations: ["Grant sales create access on Quote."],
      governorLimitConsiderations: ["Avoid recursive quote updates."],
      potentialRisks: ["Catalog is missing."],
    },
    acceptanceCriteriaMappings: [
      {
        criterion: "A sales rep can start a quote from a subscription product.",
        technicalImplementation: "Use Quote create for sales users.",
        validationApproach: "Create a quote as a sales rep.",
      },
      {
        criterion: "The quote stores the selected billing frequency.",
        technicalImplementation: "Use Quote.BillingFrequency__c.",
        validationApproach: "Save a quote with monthly and annual values.",
      },
    ],
    missingInformation: {
      missingSalesforceFields: [],
      unclearBusinessRules: ["Discount schedule is not specified."],
      missingPermissions: ["Sales create access on Quote is not confirmed."],
      unclearAutomationConditions: [],
      ambiguousRequirements: [],
    },
    assumptions: ["CPQ is licensed."],
    inventoryCorrections: [],
    ...overrides,
  };
}

function mockClaude(overrides?: Partial<ClaudeClient>): ClaudeClient {
  return {
    async analyzeOrganizationMetadata() {
      throw new Error("organization analysis should not be called");
    },
    async completeJson({ user }) {
      if (user.includes("technical implementation plan")) {
        return JSON.stringify(sampleDesign());
      }
      if (user.includes("Generate structured user stories")) {
        return JSON.stringify(SAMPLE_STORIES);
      }
      return JSON.stringify(SAMPLE_ANALYSIS);
    },
    ...overrides,
  };
}

async function waitFor(
  load: () => Promise<{ status?: string } | null | undefined>,
  expected: string,
) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const value = await load();
    if (value?.status === expected) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Did not reach status ${expected}`);
}

async function seedQuoteMetadata(
  workspaceId: string,
  connectionId: Types.ObjectId,
  userId: Types.ObjectId,
) {
  const objectJob = await MetadataExtractionJob.create({
    workspaceId,
    salesforceConnectionId: connectionId,
    createdBy: userId,
    jobType: "object_metadata",
    status: "completed",
  });
  const objectSnapshot = await SalesforceMetadataSnapshot.create({
    workspaceId,
    salesforceConnectionId: connectionId,
    extractionJobId: objectJob._id,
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
    extractionJobId: objectJob._id,
    snapshotId: objectSnapshot._id,
    apiName: "Quote",
    label: "Quote",
    custom: false,
    queryable: true,
    searchable: true,
    createable: true,
    updateable: true,
    deletable: true,
    retrieveable: true,
  });
  await SalesforceFieldMetadata.create({
    workspaceId,
    salesforceConnectionId: connectionId,
    extractionJobId: objectJob._id,
    snapshotId: objectSnapshot._id,
    objectApiName: "Quote",
    apiName: "BillingFrequency__c",
    label: "Billing Frequency",
    dataType: "string",
    required: false,
    nullable: true,
    unique: false,
    externalId: false,
    indexed: false,
  });

  const apexJob = await MetadataExtractionJob.create({
    workspaceId,
    salesforceConnectionId: connectionId,
    createdBy: userId,
    jobType: "apex_metadata",
    status: "completed",
  });
  const apexSnapshot = await SalesforceMetadataSnapshot.create({
    workspaceId,
    salesforceConnectionId: connectionId,
    extractionJobId: apexJob._id,
    version: 1,
    snapshotKind: "apex_metadata",
    status: "completed",
    salesforceApiVersion: "59.0",
    startedAt: new Date(),
    completedAt: new Date(),
  });
  await SalesforceApexClassMetadata.create({
    workspaceId,
    salesforceConnectionId: connectionId,
    extractionJobId: apexJob._id,
    snapshotId: apexSnapshot._id,
    salesforceId: "01p000000000001",
    name: "QuoteCpqService",
    apiVersion: 59,
    status: "Active",
    sourceCodeLength: 120,
    sourceCodeAvailable: false,
  });
}

describe("Project technical design", () => {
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

  async function prepareApprovedStory(
    agent: request.SuperAgentTest,
    workspaceId: string,
    claude?: Partial<ClaudeClient>,
  ) {
    const created = await withOrigin(agent.post(`/api/projects?workspaceId=${workspaceId}`))
      .field("projectName", "CPQ Rollout")
      .field("projectPrompt", "Implement CPQ for subscriptions.")
      .attach("documents", txtBuffer("CPQ must support subscriptions."), "brief.txt");
    expect(created.status).toBe(201);
    const projectId = created.body.data.project.id as string;

    await withOrigin(
      agent.post(`/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`),
    );
    await waitFor(async () => {
      const status = await agent.get(
        `/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`,
      );
      return status.body.data;
    }, "completed");

    await withOrigin(
      agent.post(`/api/projects/${projectId}/requirement-analysis?workspaceId=${workspaceId}`),
    ).send({});
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/requirement-analysis?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    await withOrigin(
      agent.post(`/api/projects/${projectId}/user-stories/generate?workspaceId=${workspaceId}`),
    );
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/user-stories/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    const listed = await agent.get(
      `/api/projects/${projectId}/user-stories?workspaceId=${workspaceId}`,
    );
    const story = listed.body.data.stories[0];
    return { projectId, story, claude };
  }

  it("rejects draft and rejected stories and generates designs for approved stories", async () => {
    const prompts: string[] = [];
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson({ user }) {
            prompts.push(user);
            if (user.includes("technical implementation plan")) {
              return JSON.stringify(sampleDesign());
            }
            if (user.includes("Generate structured user stories")) {
              return JSON.stringify(SAMPLE_STORIES);
            }
            return JSON.stringify(SAMPLE_ANALYSIS);
          },
        }),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, `td-approved-${Date.now()}`);
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Design Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const { projectId, story } = await prepareApprovedStory(agent, workspaceId);

    const blockedDraft = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    expect(blockedDraft.status).toBe(400);

    const rejectedDraft = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/user-stories/${story.id}/reject?workspaceId=${workspaceId}`,
      ),
    ).send({ reviewNote: "Not ready" });
    expect(rejectedDraft.body.data.story.status).toBe("rejected");
    const blockedRejected = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      ),
    ).send({ storyIds: [story.id] });
    expect(blockedRejected.status).toBe(400);

    await withOrigin(
      agent.post(
        `/api/projects/${projectId}/user-stories/${story.id}/approve?workspaceId=${workspaceId}`,
      ),
    );

    const started = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    expect(started.status).toBe(202);
    const job = await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    expect(job.designCount).toBe(1);
    expect(prompts.some((item) => item.includes("Quote"))).toBe(true);

    const retry = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    expect(retry.body.data.job.id).toBe(job.id);

    const list = await agent.get(
      `/api/projects/${projectId}/technical-designs?workspaceId=${workspaceId}`,
    );
    expect(list.body.data.designs).toHaveLength(1);
    const design = list.body.data.designs[0];
    expect(design.status).toBe("draft");
    expect(design.result.components.find((item: { apiName: string }) => item.apiName === "FakeObj__c").existence).toBe(
      "proposed",
    );

    const updated = await withOrigin(
      agent.patch(
        `/api/projects/${projectId}/technical-designs/${design.id}?workspaceId=${workspaceId}`,
      ),
    ).send({ implementationSummary: "Edited implementation plan." });
    expect(updated.body.data.design.result.implementationApproach.summary).toBe(
      "Edited implementation plan.",
    );

    const approved = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/${design.id}/approve?workspaceId=${workspaceId}`,
      ),
    );
    expect(approved.body.data.design.status).toBe("approved");
  });

  it("uses Salesforce metadata for reuse detection and versions regenerations", async () => {
    const captured: string[] = [];
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson({ user }) {
            captured.push(user);
            if (user.includes("technical implementation plan")) {
              return JSON.stringify(sampleDesign());
            }
            if (user.includes("Generate structured user stories")) {
              return JSON.stringify(SAMPLE_STORIES);
            }
            return JSON.stringify(SAMPLE_ANALYSIS);
          },
        }),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, `td-meta-${Date.now()}`);
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Metadata Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const me = await agent.get("/api/auth/me");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: me.body.data.user.id,
      salesforceOrgId: "00DMOCKORG000TD1",
      salesforceUserId: "005MOCKUSER000TD",
      organizationName: "Mock Salesforce Org",
      username: "mock.td@example.com",
      instanceUrl: "https://example.my.salesforce.com",
      accessTokenEncrypted: encryptField("mock-access-token", key),
      refreshTokenEncrypted: encryptField("mock-refresh-token", key),
      connectionStatus: "active",
      environment: "production",
      lastConnectedAt: new Date(),
    });
    await seedQuoteMetadata(
      workspaceId,
      connection._id,
      new Types.ObjectId(me.body.data.user.id),
    );

    const { projectId, story } = await prepareApprovedStory(agent, workspaceId);
    await withOrigin(
      agent.post(
        `/api/projects/${projectId}/user-stories/${story.id}/approve?workspaceId=${workspaceId}`,
      ),
    );

    await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      ),
    ).send({ salesforceConnectionId: connection._id.toString() });
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    expect(captured.some((item) => item.includes("QuoteCpqService"))).toBe(true);
    const list = await agent.get(
      `/api/projects/${projectId}/technical-designs?workspaceId=${workspaceId}`,
    );
    const design = list.body.data.designs[0];
    const quote = design.result.components.find((item: { apiName: string }) => item.apiName === "Quote");
    const fake = design.result.components.find((item: { apiName: string }) => item.apiName === "FakeObj__c");
    const billing = design.result.components.find(
      (item: { apiName: string }) => item.apiName === "BillingFrequency__c",
    );
    const apex = design.result.components.find(
      (item: { apiName: string }) => item.apiName === "QuoteCpqService",
    );
    expect(quote.existence).toBe("existing");
    expect(fake.existence).toBe("proposed");
    expect(billing.componentType).toBe("existing_field");
    expect(apex.existence).toBe("existing");
    expect(design.status).toBe("draft");

    const regenerated = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/${design.id}/regenerate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    expect(regenerated.status).toBe(202);
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    const after = await agent.get(
      `/api/projects/${projectId}/technical-designs/${design.id}?workspaceId=${workspaceId}`,
    );
    expect(after.body.data.design.version).toBe(2);
    expect(after.body.data.design.status).toBe("draft");
    expect(after.body.data.versions).toHaveLength(1);
    expect(await ProjectTechnicalDesignVersion.countDocuments({ designId: design.id })).toBe(1);
  });

  it("fails invalid AI JSON and isolates tenants", async () => {
    const invalidApp = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson({ user }) {
            if (user.includes("technical implementation plan")) {
              return JSON.stringify({ storyTitle: "incomplete" });
            }
            if (user.includes("Generate structured user stories")) {
              return JSON.stringify(SAMPLE_STORIES);
            }
            return JSON.stringify(SAMPLE_ANALYSIS);
          },
        }),
    });
    const agent = request.agent(invalidApp);
    await registerAndLogin(agent, `td-invalid-${Date.now()}`);
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Invalid Design Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const { projectId, story } = await prepareApprovedStory(agent, workspaceId);
    await withOrigin(
      agent.post(
        `/api/projects/${projectId}/user-stories/${story.id}/approve?workspaceId=${workspaceId}`,
      ),
    );
    await withOrigin(
      agent.post(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    const failed = await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/technical-designs/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "failed");
    expect(failed.errorMessage).toMatch(/technical design schema/i);

    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, `td-a-${Date.now()}`);
    await registerAndLogin(agentB, `td-b-${Date.now()}`);
    const workspaceA = await withOrigin(agentA.post("/api/workspaces")).send({
      name: "Workspace Alpha",
    });
    const workspaceB = await withOrigin(agentB.post("/api/workspaces")).send({
      name: "Workspace Beta",
    });
    expect(workspaceA.status).toBe(201);
    expect(workspaceB.status).toBe(201);
    const workspaceAId = workspaceA.body.data.workspace.id as string;
    const workspaceBId = workspaceB.body.data.workspace.id as string;
    const prepared = await prepareApprovedStory(agentA, workspaceAId);
    await withOrigin(
      agentA.post(
        `/api/projects/${prepared.projectId}/user-stories/${prepared.story.id}/approve?workspaceId=${workspaceAId}`,
      ),
    );

    const blocked = await agentB.get(
      `/api/projects/${prepared.projectId}/technical-designs?workspaceId=${workspaceAId}`,
    );
    expect(blocked.status).toBe(403);
    const otherWorkspace = await agentB.get(
      `/api/projects/${prepared.projectId}/technical-designs?workspaceId=${workspaceBId}`,
    );
    expect(otherWorkspace.status).toBe(404);
    expect(await ProjectTechnicalDesign.countDocuments({ projectId: prepared.projectId })).toBe(0);
  });
});
