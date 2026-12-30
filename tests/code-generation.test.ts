import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Types } from "mongoose";
import type { ClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import { Project } from "../src/modules/projects/project.model.js";
import { ProjectRequirementAnalysis } from "../src/modules/project-analysis/models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "../src/modules/project-analysis/models/project-story-generation.model.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { ProjectTechnicalDesign } from "../src/modules/project-analysis/models/project-technical-design.model.js";
import { formatSource } from "../src/modules/code-generation/format-source.js";
import { ProjectCodeGenerationJob } from "../src/modules/code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../src/modules/code-generation/models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "../src/modules/code-generation/models/project-generated-artifact-version.model.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceApexClassMetadata } from "../src/modules/salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { encryptField } from "../src/utils/field-encryption.js";
import { createMemoryProjectDocumentStorage } from "../src/modules/projects/project-document-storage.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";

const APEX_JSON = {
  files: [
    {
      apiName: "QuoteSubscriptionService",
      kind: "apex_class",
      source:
        "public with sharing class QuoteSubscriptionService {\n  public static Id createQuote() { return null; }\n}",
      dependencies: ["Quote"],
    },
    {
      apiName: "QuoteSubscriptionServiceTest",
      kind: "apex_test",
      source:
        "@IsTest\nprivate class QuoteSubscriptionServiceTest {\n  @IsTest static void createsQuote() { System.assert(true); }\n}",
      dependencies: ["QuoteSubscriptionService"],
    },
  ],
};

const LWC_JSON = {
  bundles: [
    {
      developerName: "quoteSubscriptionForm",
      html: "<template><lightning-card title=\"Quote\"></lightning-card></template>",
      js: "import { LightningElement } from 'lwc';\nexport default class QuoteSubscriptionForm extends LightningElement {}",
      css: ".host { display: block; }",
      dependencies: ["Quote"],
    },
  ],
};

const FLOW_JSON = {
  flows: [
    {
      apiName: "Quote_Subscription_Flow",
      xml: `<?xml version="1.0" encoding="UTF-8"?>\n<Flow xmlns="http://soap.sforce.com/2006/04/metadata">\n  <apiVersion>59.0</apiVersion>\n  <label>Quote Subscription Flow</label>\n  <processType>AutoLaunchedFlow</processType>\n  <start>\n    <locationX>0</locationX>\n    <locationY>0</locationY>\n    <connector><targetReference>End</targetReference></connector>\n  </start>\n</Flow>`,
      triggerObject: "Quote",
      triggerType: "RecordAfterSave",
      dependencies: ["Quote"],
    },
  ],
};

const METADATA_JSON = {
  files: [
    {
      kind: "custom_field",
      apiName: "Billing_Frequency__c",
      parentObjectApiName: "Quote",
      xml: `<?xml version="1.0" encoding="UTF-8"?>\n<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">\n  <fullName>Billing_Frequency__c</fullName>\n  <label>Billing Frequency</label>\n  <type>Text</type>\n  <length>40</length>\n</CustomField>`,
      dependencies: ["Quote"],
    },
  ],
};

function mockClaude(overrides?: Partial<ClaudeClient>): ClaudeClient {
  return {
    async analyzeOrganizationMetadata() {
      throw new Error("organization analysis should not be called");
    },
    async completeJson({ user }) {
      if (user.includes("Generate LWC bundles only")) {
        return JSON.stringify(LWC_JSON);
      }
      if (user.includes("Generate Flow XML only")) {
        return JSON.stringify(FLOW_JSON);
      }
      if (user.includes("Generate Salesforce metadata XML only")) {
        return JSON.stringify(METADATA_JSON);
      }
      if (user.includes("Generate Apex only")) {
        return JSON.stringify(APEX_JSON);
      }
      throw new Error(`Unexpected code generation prompt: ${user.slice(0, 80)}`);
    },
    ...overrides,
  };
}

async function waitFor(
  load: () => Promise<{ status?: string; errorMessage?: string } | null | undefined>,
  expected: string,
) {
  let last: { status?: string; errorMessage?: string } | null | undefined;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    last = await load();
    if (last?.status === expected) {
      return last;
    }
    if (last?.status === "failed" && expected !== "failed") {
      throw new Error(last.errorMessage ?? "Code generation failed");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(
    `Did not reach status ${expected}: ${JSON.stringify(last ?? null)}`,
  );
}

function approach() {
  return {
    summary: "Generate Quote subscription artifacts.",
    whatNeedsToBeImplemented: "Service class, LWC, flow, and billing field.",
    componentsInvolved: ["QuoteSubscriptionService"],
    whyEachComponentIsRequired: ["Service creates quotes."],
    dependencies: ["Quote"],
    executionSequence: ["Create field", "Create Apex", "Create LWC"],
    technicalConsiderations: ["with sharing"],
    securityConsiderations: ["CRUD checks"],
    governorLimitConsiderations: ["No SOQL in loops"],
    potentialRisks: ["Catalog missing"],
  };
}

async function seedApprovedDesign(input: {
  workspaceId: string;
  userId: string;
  extraComponents?: Array<Record<string, unknown>>;
  status?: "draft" | "approved" | "rejected";
}) {
  const project = await Project.create({
    projectName: "Code Gen Project",
    projectPrompt: "Implement CPQ subscription quoting.",
    status: "active",
    workspaceId: input.workspaceId,
    createdBy: input.userId,
    documents: [],
  });
  const analysis = await ProjectRequirementAnalysis.create({
    workspaceId: input.workspaceId,
    projectId: project._id,
    createdBy: input.userId,
    status: "completed",
    sourceFingerprint: `cg-analysis-${project._id.toString()}`,
    completedAt: new Date(),
    result: {
      businessRequirements: [],
      functionalRequirements: [],
      nonFunctionalRequirements: [],
      businessRules: [],
      userRoles: ["Sales Rep"],
      salesforceObjects: [],
      integrations: [],
      technicalConstraints: [],
      missingInformation: [],
      clarificationQuestions: [],
      assumptions: [],
    },
  });
  const generation = await ProjectStoryGeneration.create({
    workspaceId: input.workspaceId,
    projectId: project._id,
    analysisJobId: analysis._id,
    createdBy: input.userId,
    status: "completed",
    sourceFingerprint: `cg-stories-${project._id.toString()}`,
    storyCount: 1,
    completedAt: new Date(),
  });
  const story = await ProjectUserStory.create({
    workspaceId: input.workspaceId,
    projectId: project._id,
    generationJobId: generation._id,
    analysisJobId: analysis._id,
    storyId: "US-001",
    title: "Create a subscription quote",
    description: "Allow sales reps to create a CPQ subscription quote.",
    userRole: "Sales Rep",
    statement:
      "As a Sales Rep, I want to create a subscription quote, so that I can sell recurring products.",
    acceptanceCriteria: ["A sales rep can start a quote from a subscription product."],
    priority: "High",
    relatedRequirements: [],
    dependencies: [],
    salesforceComponents: ["Quote"],
    assumptions: [],
    status: "approved",
    reviewedAt: new Date(),
    reviewedBy: input.userId,
  });
  const design = await ProjectTechnicalDesign.create({
    workspaceId: input.workspaceId,
    projectId: project._id,
    userStoryId: story._id,
    storyId: "US-001",
    jobId: new Types.ObjectId(),
    version: 1,
    status: input.status ?? "approved",
    sourceFingerprint: `cg-design-${project._id.toString()}`,
    result: {
      storyId: "US-001",
      storyTitle: "Create a subscription quote",
      storyDescription: "Allow sales reps to create a CPQ subscription quote.",
      acceptanceCriteria: ["A sales rep can start a quote from a subscription product."],
      components: [
        {
          componentType: "standard_object",
          apiName: "Quote",
          existence: "proposed",
          reusable: false,
          rationale: "Quote header",
        },
        {
          componentType: "apex_class",
          apiName: "QuoteSubscriptionService",
          existence: "proposed",
          reusable: false,
          rationale: "Create subscription quotes",
        },
        {
          componentType: "lwc",
          apiName: "quoteSubscriptionForm",
          existence: "proposed",
          reusable: false,
          rationale: "Capture quote input",
        },
        {
          componentType: "record_triggered_flow",
          apiName: "Quote_Subscription_Flow",
          existence: "proposed",
          reusable: false,
          rationale: "Automate after quote save",
        },
        {
          componentType: "new_field",
          apiName: "Billing_Frequency__c",
          parentObjectApiName: "Quote",
          existence: "proposed",
          reusable: false,
          rationale: "Store billing frequency",
        },
        ...(input.extraComponents ?? []),
      ],
      reusableComponents: [],
      implementationApproach: approach(),
      acceptanceCriteriaMappings: [
        {
          criterion: "A sales rep can start a quote from a subscription product.",
          technicalImplementation: "Use QuoteSubscriptionService",
          validationApproach: "Call the service in a test.",
        },
      ],
      missingInformation: {
        missingSalesforceFields: [],
        unclearBusinessRules: [],
        missingPermissions: [],
        unclearAutomationConditions: [],
        ambiguousRequirements: [],
      },
      assumptions: [],
      inventoryCorrections: [],
    },
  });
  return { project, story, design };
}

describe("formatSource", () => {
  it("lays out single-line files and leaves formatted ones alone", () => {
    const xml = `<CustomField><fullName>A__c</fullName><label>${"x".repeat(80)}</label><valueSet><sorted>false</sorted></valueSet></CustomField>`;
    expect(formatSource(xml, "xml")).toContain("\n    <valueSet>\n        <sorted>false</sorted>\n    </valueSet>\n</CustomField>");
    const js = `import { LightningElement } from 'lwc'; export default class A extends LightningElement { run() { for (let i = 0; i < 2; i++) { log('a;b'); } } }`;
    expect(formatSource(js, "javascript")).toContain("    run() {\n        for (let i = 0; i < 2; i++) {\n            log('a;b');\n        }\n    }\n}");
    expect(formatSource(APEX_JSON.files[0]!.source, "apex")).toBe(APEX_JSON.files[0]!.source);
  });
});

describe("Salesforce code generation", () => {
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

  it("rejects draft designs and generates Apex, LWC, Flow, and metadata for approved designs", async () => {
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, `cg-ok-${Date.now()}`);
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Code Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const me = await agent.get("/api/auth/me");
    const userId = me.body.data.user.id as string;

    const draft = await seedApprovedDesign({
      workspaceId,
      userId,
      status: "draft",
    });
    const blocked = await withOrigin(
      agent.post(
        `/api/projects/${draft.project._id.toString()}/code-generation/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    expect(blocked.status).toBe(400);

    const rejected = await seedApprovedDesign({
      workspaceId,
      userId,
      status: "rejected",
    });
    const blockedRejected = await withOrigin(
      agent.post(
        `/api/projects/${rejected.project._id.toString()}/code-generation/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    expect(blockedRejected.status).toBe(400);

    const approved = await seedApprovedDesign({ workspaceId, userId });
    const projectId = approved.project._id.toString();
    const started = await withOrigin(
      agent.post(`/api/projects/${projectId}/code-generation/generate?workspaceId=${workspaceId}`),
    ).send({});
    expect(started.status).toBe(202);
    const job = await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/code-generation/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    expect(job.artifactCount).toBeGreaterThan(3);

    const retry = await withOrigin(
      agent.post(`/api/projects/${projectId}/code-generation/generate?workspaceId=${workspaceId}`),
    ).send({});
    expect(retry.body.data.job.id).toBe(job.id);

    const list = await agent.get(
      `/api/projects/${projectId}/code-generation/artifacts?workspaceId=${workspaceId}`,
    );
    const artifacts = list.body.data.artifacts as Array<{
      id: string;
      kind: string;
      fileName: string;
      action: string;
      status: string;
      packagePath: string;
    }>;
    expect(artifacts.some((item) => item.kind === "apex_class")).toBe(true);
    expect(artifacts.some((item) => item.kind === "apex_test")).toBe(true);
    expect(artifacts.some((item) => item.kind === "lwc_js")).toBe(true);
    expect(artifacts.some((item) => item.kind === "flow_xml")).toBe(true);
    expect(artifacts.some((item) => item.kind === "custom_field")).toBe(true);
    expect(artifacts.every((item) => item.status === "draft")).toBe(true);
    expect(artifacts.every((item) => !item.packagePath.includes("C:\\"))).toBe(true);

    const sourceFile = artifacts.find((item) => item.kind === "apex_class")!;
    const detail = await agent.get(
      `/api/projects/${projectId}/code-generation/artifacts/${sourceFile.id}?workspaceId=${workspaceId}`,
    );
    expect(detail.body.data.artifact.content).toContain("class QuoteSubscriptionService");

    const edited = await withOrigin(
      agent.patch(
        `/api/projects/${projectId}/code-generation/artifacts/${sourceFile.id}?workspaceId=${workspaceId}`,
      ),
    ).send({ content: "public with sharing class QuoteSubscriptionService { }" });
    expect(edited.body.data.artifact.content).toContain("QuoteSubscriptionService");

    const approvedFile = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/code-generation/artifacts/${sourceFile.id}/approve?workspaceId=${workspaceId}`,
      ),
    );
    expect(approvedFile.body.data.artifact.status).toBe("approved");

    const lwcFile = artifacts.find((item) => item.kind === "lwc_js")!;
    const rejectedFile = await withOrigin(
      agent.post(
        `/api/projects/${projectId}/code-generation/artifacts/${lwcFile.id}/reject?workspaceId=${workspaceId}`,
      ),
    ).send({ reviewNote: "Needs a form field for billing frequency." });
    expect(rejectedFile.body.data.artifact.status).toBe("rejected");

    const zip = await agent
      .get(`/api/projects/${projectId}/code-generation/download?workspaceId=${workspaceId}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(zip.status).toBe(200);
    expect(zip.headers["content-type"]).toMatch(/zip/);
    expect(zip.headers["content-disposition"]).toContain(".zip");
    expect(zip.headers["content-disposition"]).not.toContain("C:\\");
    expect(Buffer.isBuffer(zip.body)).toBe(true);
    expect(zip.body.subarray(0, 2).toString("utf8")).toBe("PK");
    expect(zip.body.toString("utf8")).toContain("manifest/package.xml");
    expect(zip.body.toString("utf8")).toContain("QuoteSubscriptionService.cls");

    const designId = job.technicalDesignIds[0] as string;
    const otherId = new Types.ObjectId().toString();
    const scoped = (path: string, id: string) =>
      agent.get(`/api/projects/${projectId}/code-generation/${path}?workspaceId=${workspaceId}&designId=${id}`);
    expect((await scoped("generate", designId)).body.data.job.id).toBe(job.id);
    expect((await scoped("generate", otherId)).body.data.job).toBeNull();
    expect((await scoped("download", designId)).status).toBe(200);
    expect((await scoped("download", otherId)).status).toBe(404);

    const design = await ProjectTechnicalDesign.findById(designId);
    const removed = await withOrigin(
      agent.delete(
        `/api/projects/${projectId}/user-stories/${design!.userStoryId.toString()}?workspaceId=${workspaceId}`,
      ),
    );
    expect(removed.status).toBe(200);
    expect(await ProjectTechnicalDesign.countDocuments({ projectId })).toBe(0);
    expect(await ProjectGeneratedArtifact.countDocuments({ projectId })).toBe(0);
  });

  it("protects existing Apex and versions regenerations", async () => {
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, `cg-reuse-${Date.now()}`);
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Reuse Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const me = await agent.get("/api/auth/me");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const connection = await SalesforceConnection.create({
      workspaceId,
      connectedBy: me.body.data.user.id,
      salesforceOrgId: "00DMOCKORG000CG1",
      salesforceUserId: "005MOCKUSER000CG",
      organizationName: "Mock Salesforce Org",
      username: "mock.cg@example.com",
      instanceUrl: "https://example.my.salesforce.com",
      accessTokenEncrypted: encryptField("mock-access-token", key),
      refreshTokenEncrypted: encryptField("mock-refresh-token", key),
      connectionStatus: "active",
      environment: "production",
      lastConnectedAt: new Date(),
    });
    const apexJob = await MetadataExtractionJob.create({
      workspaceId,
      salesforceConnectionId: connection._id,
      createdBy: me.body.data.user.id,
      jobType: "apex_metadata",
      status: "completed",
    });
    const snapshot = await SalesforceMetadataSnapshot.create({
      workspaceId,
      salesforceConnectionId: connection._id,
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
      salesforceConnectionId: connection._id,
      extractionJobId: apexJob._id,
      snapshotId: snapshot._id,
      salesforceId: "01p000000000CG1",
      name: "QuoteCpqService",
      apiVersion: 59,
      status: "Active",
      sourceCodeLength: 80,
      sourceCodeAvailable: false,
    });

    const seeded = await seedApprovedDesign({
      workspaceId,
      userId: me.body.data.user.id,
      extraComponents: [
        {
          componentType: "apex_class",
          apiName: "QuoteCpqService",
          existence: "existing",
          reusable: true,
          rationale: "Already in the org",
        },
      ],
    });
    const projectId = seeded.project._id.toString();
    const started = await withOrigin(
      agent.post(`/api/projects/${projectId}/code-generation/generate?workspaceId=${workspaceId}`),
    ).send({ salesforceConnectionId: connection._id.toString() });
    expect(started.status).toBe(202);
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/code-generation/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    const list = await agent.get(
      `/api/projects/${projectId}/code-generation/artifacts?workspaceId=${workspaceId}`,
    );
    const reused = list.body.data.artifacts.find(
      (item: { apiName: string }) => item.apiName === "QuoteCpqService",
    );
    expect(reused.action).toBe("reuse");
    expect(reused.status).toBe("draft");

    const created = list.body.data.artifacts.find(
      (item: { apiName: string; kind: string }) =>
        item.apiName === "QuoteSubscriptionService" && item.kind === "apex_class",
    );
    await withOrigin(
      agent.post(`/api/projects/${projectId}/code-generation/regenerate?workspaceId=${workspaceId}`),
    ).send({});
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/code-generation/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    const after = await agent.get(
      `/api/projects/${projectId}/code-generation/artifacts/${created.id}?workspaceId=${workspaceId}`,
    );
    expect(after.body.data.artifact.version).toBe(2);
    expect(after.body.data.versions).toHaveLength(1);
    expect(await ProjectGeneratedArtifactVersion.countDocuments({ artifactId: created.id })).toBe(1);
  });

  it("keeps partial results, tolerates loose output, and retries only what failed", async () => {
    const calls: string[] = [];
    let lwcWorks = false;
    const base = mockClaude();
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson(input) {
            calls.push(/\n\nGenerate (\w+)/.exec(input.user)![1]!);
            if (input.user.includes("Generate LWC bundles only") && !lwcWorks) throw new Error("boom");
            if (input.user.includes("Generate Salesforce metadata XML only")) {
              const file = METADATA_JSON.files[0]!;
              return JSON.stringify({
                files: [{ kind: "CustomField", apiName: "Quote.Billing_Frequency__c", content: file.xml, notes: null, dependencies: null }],
              });
            }
            if (input.user.includes("Generate Apex only")) {
              return JSON.stringify({
                files: APEX_JSON.files.map((file) => ({ name: `${file.apiName}.cls`, code: file.source })),
              });
            }
            return base.completeJson(input);
          },
        }),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, `cg-partial-${Date.now()}`);
    const workspaceId = (await withOrigin(agent.post("/api/workspaces")).send({ name: "Partial" })).body.data.workspace.id as string;
    const userId = (await agent.get("/api/auth/me")).body.data.user.id as string;
    const seeded = await seedApprovedDesign({ workspaceId, userId });
    const url = `/api/projects/${seeded.project._id.toString()}/code-generation/generate?workspaceId=${workspaceId}`;
    const load = async () => (await agent.get(url)).body.data.job;

    const stuck = await ProjectCodeGenerationJob.create({
      workspaceId,
      projectId: seeded.project._id,
      createdBy: userId,
      status: "processing",
      sourceFingerprint: "old",
      technicalDesignIds: [seeded.design._id],
    });
    await ProjectCodeGenerationJob.collection.updateOne({ _id: stuck._id }, { $set: { updatedAt: new Date(0) } });
    expect(await load()).toMatchObject({ status: "failed", errorCode: "CODE_GENERATION_INTERRUPTED" });

    await withOrigin(agent.post(url)).send({});
    expect((await waitFor(load, "completed_with_errors")).errorMessage).toBe("Lightning web components: boom");
    expect(calls.filter((call) => call === "LWC")).toHaveLength(2);
    const saved = await ProjectGeneratedArtifact.find({ projectId: seeded.project._id });
    expect(saved.find((item) => item.kind === "custom_field")?.parentObjectApiName).toBe("Quote");
    expect(saved.find((item) => item.kind === "apex_test")?.apiName).toBe("QuoteSubscriptionServiceTest");

    calls.length = 0;
    lwcWorks = true;
    await withOrigin(agent.post(url)).send({});
    expect(await waitFor(load, "completed")).toMatchObject({ artifactCount: saved.length + 4 });
    expect(calls).toEqual(["LWC"]);
  });

  it("fails invalid AI JSON and isolates tenants", async () => {
    const invalidApp = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson() {
            return JSON.stringify({ files: [{ title: "nope" }] });
          },
        }),
    });
    const agent = request.agent(invalidApp);
    await registerAndLogin(agent, `cg-invalid-${Date.now()}`);
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Invalid Code Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const me = await agent.get("/api/auth/me");
    const seeded = await seedApprovedDesign({
      workspaceId,
      userId: me.body.data.user.id,
    });
    await withOrigin(
      agent.post(
        `/api/projects/${seeded.project._id.toString()}/code-generation/generate?workspaceId=${workspaceId}`,
      ),
    ).send({});
    const failed = await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${seeded.project._id.toString()}/code-generation/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "failed");
    expect(failed.errorMessage).toMatch(/schema/i);

    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, `cg-a-${Date.now()}`);
    await registerAndLogin(agentB, `cg-b-${Date.now()}`);
    const workspaceA = await withOrigin(agentA.post("/api/workspaces")).send({
      name: "Workspace Alpha",
    });
    const workspaceB = await withOrigin(agentB.post("/api/workspaces")).send({
      name: "Workspace Beta",
    });
    expect(workspaceA.status).toBe(201);
    expect(workspaceB.status).toBe(201);
    const meA = await agentA.get("/api/auth/me");
    const seededA = await seedApprovedDesign({
      workspaceId: workspaceA.body.data.workspace.id,
      userId: meA.body.data.user.id,
    });
    const blocked = await agentB.get(
      `/api/projects/${seededA.project._id.toString()}/code-generation/artifacts?workspaceId=${workspaceA.body.data.workspace.id}`,
    );
    expect(blocked.status).toBe(403);
    const other = await agentB.get(
      `/api/projects/${seededA.project._id.toString()}/code-generation/artifacts?workspaceId=${workspaceB.body.data.workspace.id}`,
    );
    expect(other.status).toBe(404);
    expect(
      await ProjectGeneratedArtifact.countDocuments({ projectId: seededA.project._id }),
    ).toBe(0);
  });
});
