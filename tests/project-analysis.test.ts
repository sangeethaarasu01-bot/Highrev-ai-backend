import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { ClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { createMemoryProjectDocumentStorage } from "../src/modules/projects/project-document-storage.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";
import { docxBufferWithText, txtBuffer } from "./document-fixtures.js";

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
  salesforceObjects: [],
  integrations: [],
  technicalConstraints: [],
  missingInformation: ["Pricing catalog was not provided."],
  clarificationQuestions: ["Which billing frequencies are in scope?"],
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

function mockClaude(overrides?: Partial<ClaudeClient>): ClaudeClient {
  return {
    async analyzeOrganizationMetadata() {
      throw new Error("organization analysis should not be called");
    },
    async completeJson({ user }) {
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
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const value = await load();
    if (value?.status === expected) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Did not reach status ${expected}`);
}

describe("Project document analysis", () => {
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

  async function createProjectWithTxt(agent: request.SuperAgentTest, workspaceId: string) {
    const created = await withOrigin(agent.post(`/api/projects?workspaceId=${workspaceId}`))
      .field("projectName", "CPQ Rollout")
      .field("projectPrompt", "Implement CPQ for subscriptions.")
      .attach("documents", txtBuffer("CPQ must support subscriptions."), "brief.txt");
    expect(created.status).toBe(201);
    return created.body.data.project.id as string;
  }

  it("extracts multiple documents and keeps original files", async () => {
    const storage = createMemoryProjectDocumentStorage();
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: storage,
      claudeClientFactory: () => mockClaude(),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "analysis-owner");
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Analysis Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;

    const created = await withOrigin(agent.post(`/api/projects?workspaceId=${workspaceId}`))
      .field("projectName", "CPQ Rollout")
      .field("projectPrompt", "Implement CPQ for subscriptions.")
      .attach("documents", txtBuffer("First document requirement."), "brief.txt")
      .attach("documents", await docxBufferWithText("Second document requirement."), "scope.docx");
    expect(created.status).toBe(201);
    const projectId = created.body.data.project.id as string;
    const documentId = created.body.data.project.documents[0].id as string;

    const started = await withOrigin(
      agent.post(`/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`),
    );
    expect(started.status).toBe(202);

    await waitFor(async () => {
      const status = await agent.get(
        `/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`,
      );
      return status.body.data;
    }, "completed");

    const status = await agent.get(
      `/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`,
    );
    expect(status.body.data.documents).toHaveLength(2);
    expect(status.body.data.documents.every((item: { status: string }) => item.status === "completed")).toBe(
      true,
    );

    const download = await agent.get(
      `/api/projects/${projectId}/documents/${documentId}?workspaceId=${workspaceId}`,
    );
    expect(download.status).toBe(200);
    expect(download.text).toContain("First document requirement.");
  });

  it("runs requirement analysis and story generation with a mocked provider", async () => {
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "analysis-flow");
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Flow Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const projectId = await createProjectWithTxt(agent, workspaceId);

    await withOrigin(
      agent.post(`/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`),
    );
    await waitFor(async () => {
      const status = await agent.get(
        `/api/projects/${projectId}/documents/process?workspaceId=${workspaceId}`,
      );
      return status.body.data;
    }, "completed");

    const analysisStart = await withOrigin(
      agent.post(`/api/projects/${projectId}/requirement-analysis?workspaceId=${workspaceId}`),
    ).send({});
    expect(analysisStart.status).toBe(202);
    const analysis = await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/requirement-analysis?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    expect(analysis.result.businessRequirements[0].id).toBe("BR-001");
    expect(analysis.result.missingInformation).toContain("Pricing catalog was not provided.");

    const retry = await withOrigin(
      agent.post(`/api/projects/${projectId}/requirement-analysis?workspaceId=${workspaceId}`),
    ).send({});
    expect(retry.body.data.job.id).toBe(analysis.id);

    const generate = await withOrigin(
      agent.post(`/api/projects/${projectId}/user-stories/generate?workspaceId=${workspaceId}`),
    );
    expect(generate.status).toBe(202);
    await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/user-stories/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    const list = await agent.get(
      `/api/projects/${projectId}/user-stories?workspaceId=${workspaceId}`,
    );
    expect(list.body.data.stories).toHaveLength(1);
    const story = list.body.data.stories[0];
    expect(story.status).toBe("draft");
    expect(story.statement).toMatch(/^As a /);

    const generateAgain = await withOrigin(
      agent.post(`/api/projects/${projectId}/user-stories/generate?workspaceId=${workspaceId}`),
    );
    expect(generateAgain.body.data.job.id).toBe(generate.body.data.job.id);
    const listedAgain = await agent.get(
      `/api/projects/${projectId}/user-stories?workspaceId=${workspaceId}`,
    );
    expect(listedAgain.body.data.stories).toHaveLength(1);
  });

  it("rejects invalid AI story JSON and supports edit, approve, and reject", async () => {
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson({ user }) {
            if (user.includes("Generate structured user stories")) {
              return JSON.stringify({ stories: [{ title: "incomplete" }] });
            }
            return JSON.stringify(SAMPLE_ANALYSIS);
          },
        }),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "analysis-invalid");
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Invalid Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const projectId = await createProjectWithTxt(agent, workspaceId);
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
    const failed = await waitFor(async () => {
      const response = await agent.get(
        `/api/projects/${projectId}/user-stories/generate?workspaceId=${workspaceId}`,
      );
      return response.body.data.job;
    }, "failed");
    expect(failed.errorMessage).toMatch(/user story schema/i);

    const validApp = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const validAgent = request.agent(validApp);
    await registerAndLogin(validAgent, "analysis-edit");
    const validWorkspace = await withOrigin(validAgent.post("/api/workspaces")).send({
      name: "Edit Workspace",
    });
    const validWorkspaceId = validWorkspace.body.data.workspace.id as string;
    const validProjectId = await createProjectWithTxt(validAgent, validWorkspaceId);
    await withOrigin(
      validAgent.post(
        `/api/projects/${validProjectId}/documents/process?workspaceId=${validWorkspaceId}`,
      ),
    );
    await waitFor(async () => {
      const status = await validAgent.get(
        `/api/projects/${validProjectId}/documents/process?workspaceId=${validWorkspaceId}`,
      );
      return status.body.data;
    }, "completed");
    await withOrigin(
      validAgent.post(
        `/api/projects/${validProjectId}/requirement-analysis?workspaceId=${validWorkspaceId}`,
      ),
    ).send({});
    await waitFor(async () => {
      const response = await validAgent.get(
        `/api/projects/${validProjectId}/requirement-analysis?workspaceId=${validWorkspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    await withOrigin(
      validAgent.post(
        `/api/projects/${validProjectId}/user-stories/generate?workspaceId=${validWorkspaceId}`,
      ),
    );
    await waitFor(async () => {
      const response = await validAgent.get(
        `/api/projects/${validProjectId}/user-stories/generate?workspaceId=${validWorkspaceId}`,
      );
      return response.body.data.job;
    }, "completed");

    const listed = await validAgent.get(
      `/api/projects/${validProjectId}/user-stories?workspaceId=${validWorkspaceId}`,
    );
    const storyId = listed.body.data.stories[0].id as string;

    const updated = await withOrigin(
      validAgent.patch(
        `/api/projects/${validProjectId}/user-stories/${storyId}?workspaceId=${validWorkspaceId}`,
      ),
    ).send({
      title: "Create a CPQ subscription quote",
      priority: "Critical",
    });
    expect(updated.body.data.story.title).toBe("Create a CPQ subscription quote");
    expect(updated.body.data.story.priority).toBe("Critical");
    expect(updated.body.data.story.status).toBe("draft");

    const approved = await withOrigin(
      validAgent.post(
        `/api/projects/${validProjectId}/user-stories/${storyId}/approve?workspaceId=${validWorkspaceId}`,
      ),
    );
    expect(approved.body.data.story.status).toBe("approved");

    const secondCreate = await withOrigin(
      validAgent.post(`/api/projects?workspaceId=${validWorkspaceId}`),
    )
      .field("projectName", "Second")
      .field("projectPrompt", "Another project")
      .attach("documents", txtBuffer("Another requirement."), "other.txt");
    const secondId = secondCreate.body.data.project.id as string;
    await withOrigin(
      validAgent.post(
        `/api/projects/${secondId}/documents/process?workspaceId=${validWorkspaceId}`,
      ),
    );
    await waitFor(async () => {
      const status = await validAgent.get(
        `/api/projects/${secondId}/documents/process?workspaceId=${validWorkspaceId}`,
      );
      return status.body.data;
    }, "completed");
    await withOrigin(
      validAgent.post(
        `/api/projects/${secondId}/requirement-analysis?workspaceId=${validWorkspaceId}`,
      ),
    ).send({});
    await waitFor(async () => {
      const response = await validAgent.get(
        `/api/projects/${secondId}/requirement-analysis?workspaceId=${validWorkspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    await withOrigin(
      validAgent.post(
        `/api/projects/${secondId}/user-stories/generate?workspaceId=${validWorkspaceId}`,
      ),
    );
    await waitFor(async () => {
      const response = await validAgent.get(
        `/api/projects/${secondId}/user-stories/generate?workspaceId=${validWorkspaceId}`,
      );
      return response.body.data.job;
    }, "completed");
    const secondStories = await validAgent.get(
      `/api/projects/${secondId}/user-stories?workspaceId=${validWorkspaceId}`,
    );
    const rejectId = secondStories.body.data.stories[0].id as string;
    const rejected = await withOrigin(
      validAgent.post(
        `/api/projects/${secondId}/user-stories/${rejectId}/reject?workspaceId=${validWorkspaceId}`,
      ),
    ).send({ reviewNote: "Out of scope" });
    expect(rejected.body.data.story.status).toBe("rejected");
    expect(rejected.body.data.story.reviewNote).toBe("Out of scope");
  });

  it("creates, edits, keeps, and deletes manual user stories", async () => {
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () =>
        mockClaude({
          async completeJson({ user }) {
            if (user.includes("Generate structured user stories")) {
              return JSON.stringify({
                stories: [{ ...SAMPLE_STORIES.stories[0], feature: "Quoting" }],
              });
            }
            return JSON.stringify(SAMPLE_ANALYSIS);
          },
        }),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "analysis-manual");
    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Manual Workspace",
    });
    const workspaceId = workspace.body.data.workspace.id as string;
    const projectId = await createProjectWithTxt(agent, workspaceId);
    const url = (path: string) => `/api/projects/${projectId}${path}?workspaceId=${workspaceId}`;
    const manual = {
      feature: "Billing",
      title: "Send invoices",
      description: "Send invoices to customers.",
      userRole: "Billing Clerk",
      statement: "As a Billing Clerk, I want to send invoices, so that customers pay.",
      acceptanceCriteria: ["An invoice is emailed."],
    };

    const invalid = await withOrigin(agent.post(url("/user-stories"))).send({ title: "x" });
    expect(invalid.status).toBe(400);

    const created = await withOrigin(agent.post(url("/user-stories"))).send(manual);
    expect(created.status).toBe(201);
    const story = created.body.data.story;
    expect(story).toMatchObject({
      storyId: "US-001",
      feature: "Billing",
      priority: "Medium",
      status: "draft",
    });
    expect(story.generationJobId).toBeUndefined();

    await withOrigin(agent.post(url("/requirement-analysis"))).send({});
    await waitFor(
      async () => (await agent.get(url("/requirement-analysis"))).body.data.job,
      "completed",
    );
    const waitForStories = () =>
      waitFor(
        async () => (await agent.get(url("/user-stories/generate"))).body.data.job,
        "completed",
      );
    const first = await withOrigin(agent.post(url("/user-stories/generate")));
    await waitForStories();
    const forced = await withOrigin(agent.post(url("/user-stories/generate"))).send({
      force: true,
    });
    expect(forced.body.data.job.id).not.toBe(first.body.data.job.id);
    await waitForStories();

    const list = (await agent.get(url("/user-stories"))).body.data.stories;
    expect(list.map((item: { feature: string }) => item.feature)).toEqual(["Billing", "Quoting"]);
    expect(list[0].id).toBe(story.id);

    const cleared = await withOrigin(agent.patch(url(`/user-stories/${story.id}`))).send({
      feature: "",
    });
    expect(cleared.body.data.story.feature).toBeUndefined();

    const job = await agent.get(`${url("/technical-designs/generate")}&storyId=${story.id}`);
    expect(job.body.data.job).toBeNull();

    await withOrigin(agent.post(url(`/user-stories/${list[1].id}/approve`)));
    await withOrigin(agent.post(url("/user-stories/generate"))).send({ force: true });
    const deduped = await waitFor(
      async () => (await agent.get(url("/user-stories/generate"))).body.data.job,
      "completed",
    );
    expect(deduped).toMatchObject({ storyCount: 0 });
    expect(await ProjectUserStory.countDocuments({ projectId })).toBe(2);

    const removed = await withOrigin(agent.delete(url(`/user-stories/${story.id}`)));
    expect(removed.status).toBe(200);
    const missing = await withOrigin(agent.delete(url(`/user-stories/${story.id}`)));
    expect(missing.status).toBe(404);
  });

  it("blocks cross-workspace access to analysis and stories", async () => {
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: createMemoryProjectDocumentStorage(),
      claudeClientFactory: () => mockClaude(),
    });
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, `tenant-a-${Date.now()}`);
    await registerAndLogin(agentB, `tenant-b-${Date.now()}`);
    const workspaceA = await withOrigin(agentA.post("/api/workspaces")).send({ name: "Workspace A" });
    const workspaceB = await withOrigin(agentB.post("/api/workspaces")).send({ name: "Workspace B" });
    expect(workspaceA.status).toBe(201);
    expect(workspaceB.status).toBe(201);
    const workspaceAId = workspaceA.body.data.workspace.id as string;
    const workspaceBId = workspaceB.body.data.workspace.id as string;
    const projectId = await createProjectWithTxt(agentA, workspaceAId);

    const blocked = await agentB.get(
      `/api/projects/${projectId}/requirement-analysis?workspaceId=${workspaceAId}`,
    );
    expect(blocked.status).toBe(403);

    const otherWorkspace = await agentB.get(
      `/api/projects/${projectId}/user-stories?workspaceId=${workspaceBId}`,
    );
    expect(otherWorkspace.status).toBe(404);
    expect(await ProjectUserStory.countDocuments({ projectId })).toBe(0);
  });
});
