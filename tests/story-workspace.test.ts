import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ProjectGeneratedArtifact } from "../src/modules/code-generation/models/project-generated-artifact.model.js";
import { ProjectTechnicalDesign } from "../src/modules/project-analysis/models/project-technical-design.model.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { Project } from "../src/modules/projects/project.model.js";
import { StoryWorkspace } from "../src/modules/story-workspace/story-workspace.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";

type Workspace = {
  tasks: Record<string, { status: string; errorMessage?: string }>;
  chats: Record<string, Array<{ role: string; content: string; applied?: boolean }>>;
  records: Array<{ id: string; objectApiName: string; purpose: string; fields: string[]; rows: string[][] }>;
  tests: Array<{ id: string; status: string; category: string }>;
  designReviewer?: string;
};

const scenarios = [
  { title: "Create a quote", category: "ui", criteria: "Quote is created", steps: [{ title: "Open", description: "Open the form" }] },
  { title: "Service saves", category: "api", criteria: "Service saves", steps: [{ title: "Call", description: "Call the service" }] },
];

let chatReply: unknown;

async function completeJson({ user }: { user: string }) {
  if (user.includes("Generate data records")) {
    return JSON.stringify({
      note: "Seed data",
      recordSets: [{ objectApiName: "Quote", purpose: "Header", fields: ["Name", "Total"], rows: [["Q1", 10]] }],
    });
  }
  if (user.includes("Generate test scenarios")) return JSON.stringify({ scenarios });
  const marker = "Evaluate these test scenarios:\n";
  if (user.includes(marker)) {
    const input = JSON.parse(user.split(marker)[1]!.split("\n")[0]!) as Array<{ id: string; category: string }>;
    return JSON.stringify({
      results: input.map((item) => ({
        id: item.id,
        summary: "Checked",
        steps: [{ status: item.category === "ui" ? "passed" : "failed", detail: "See QuoteService" }],
      })),
    });
  }
  return typeof chatReply === "string" ? chatReply : JSON.stringify(chatReply);
}

async function setup(status: "draft" | "approved") {
  const app = createTestApp(() => "connected", {
    claudeClientFactory: () => ({
      analyzeOrganizationMetadata: async () => {
        throw new Error("unused");
      },
      completeJson,
    }),
  });
  const agent = request.agent(app);
  const { fullName } = await registerAndLogin(agent, "ws");
  const created = await withOrigin(agent.post("/api/workspaces")).send({ name: "Workspace" });
  const workspaceId = created.body.data.workspace.id as string;
  const userId = (await agent.get("/api/auth/me")).body.data.user.id as string;
  const project = await Project.create({
    projectName: "P",
    projectPrompt: "Build quoting",
    status: "active",
    workspaceId,
    createdBy: userId,
    documents: [],
  });
  const base = { workspaceId, projectId: project._id };
  const story = await ProjectUserStory.create({
    ...base,
    storyId: "US-001",
    title: "Quote",
    description: "Create quotes",
    userRole: "Rep",
    statement: "As a rep I want quotes",
    acceptanceCriteria: ["Quote is created"],
    priority: "High",
    status: "approved",
  });
  const design = await ProjectTechnicalDesign.create({
    ...base,
    userStoryId: story._id,
    storyId: "US-001",
    jobId: new Types.ObjectId(),
    status,
    sourceFingerprint: "f",
    result: {
      storyId: "US-001",
      storyTitle: "Quote",
      storyDescription: "Create quotes",
      acceptanceCriteria: ["Quote is created"],
      components: [{ componentType: "apex_class", apiName: "QuoteService", existence: "proposed", reusable: false, rationale: "Logic" }],
      implementationApproach: { summary: "Old summary", whatNeedsToBeImplemented: "Service", dependencies: ["Quote"] },
      acceptanceCriteriaMappings: [{ criterion: "Quote is created", technicalImplementation: "Service", validationApproach: "Test" }],
      missingInformation: {},
    },
  });
  const artifact = await ProjectGeneratedArtifact.create({
    ...base,
    userStoryId: story._id,
    technicalDesignId: design._id,
    jobId: new Types.ObjectId(),
    storyId: "US-001",
    category: "apex",
    kind: "apex_class",
    apiName: "QuoteService",
    fileName: "QuoteService.cls",
    packagePath: "classes/QuoteService.cls",
    language: "apex",
    content: "public class QuoteService {}",
    action: "create",
    sourceFingerprint: "f",
  });

  const url = (path: string) => `/api/projects/${project.id}${path}?workspaceId=${workspaceId}`;
  const storyPath = `/user-stories/${story.id}`;
  const post = (path: string, body: object = {}) => withOrigin(agent.post(url(path))).send(body);
  const ws = `/user-stories/${story.id}/workspace`;
  const get = async () => (await agent.get(url(ws))).body.data.workspace as Workspace;
  const settle = async (section: string) => {
    for (let i = 0; i < 100; i += 1) {
      const data = await get();
      if (data.tasks[section] && data.tasks[section]!.status !== "processing") return data;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error("Task did not finish");
  };
  const chat = async (section: string, message = "Change it") => {
    expect((await post(`${ws}/chat`, { section, message })).status).toBe(202);
    return settle(section);
  };
  return { app, agent, url, post, ws, storyPath, get, settle, chat, design, artifact, fullName };
}

describe("story workspace", () => {
  beforeAll(startMemoryDatabase);
  afterAll(stopMemoryDatabase);
  beforeEach(async () => {
    await clearDatabase();
    chatReply = { reply: "Hello" };
  });

  it("applies chat changes to a draft design and locks it once approved", async () => {
    const t = await setup("draft");
    expect((await t.post(`${t.ws}/records/generate`)).status).toBe(400);

    chatReply = {
      reply: "Updated.\n```apex\ninsert q;\n```",
      changes: { implementationApproach: { summary: "New summary" } },
    };
    const first = await t.chat("design");
    expect(first.chats.design!.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(first.chats.design![1]!.applied).toBe(true);
    let design = (await ProjectTechnicalDesign.findById(t.design._id))!;
    expect(design.version).toBe(2);
    expect(design.result.implementationApproach.summary).toBe("New summary");
    expect([...design.result.implementationApproach.dependencies]).toEqual(["Quote"]);

    await t.post(`/technical-designs/${t.design.id}/approve`);
    chatReply = { reply: "Locked", changes: { implementationApproach: { summary: "Ignored" } } };
    const second = await t.chat("design");
    expect(second.designReviewer).toBe(t.fullName);
    expect(second.chats.design).toHaveLength(4);
    design = (await ProjectTechnicalDesign.findById(t.design._id))!;
    expect(design.result.implementationApproach.summary).toBe("New summary");

    chatReply = "not json";
    const failed = await t.chat("design");
    expect(failed.tasks.design!.status).toBe("failed");
    expect(failed.chats.design).toHaveLength(4);

    const reopened = await t.post(`/technical-designs/${t.design.id}/reopen`);
    expect(reopened.body.data.design.status).toBe("draft");

    const cleared = await withOrigin(t.agent.delete(t.url(`${t.ws}/chat/design`)));
    expect(cleared.body.data.workspace.chats.design).toEqual([]);
  });

  it("manages records, code edits, tests, and completion", async () => {
    const t = await setup("approved");

    await t.post(`${t.ws}/records/generate`);
    const records = (await t.settle("records")).records;
    expect(records[0]!.rows).toEqual([["Q1", "10"]]);
    const saved = await withOrigin(t.agent.patch(t.url(`${t.ws}/records`))).send({
      records: [{ ...records[0], rows: [["Q2", "20"]] }],
    });
    expect(saved.body.data.workspace.records[0].rows).toEqual([["Q2", "20"]]);
    const invalid = await withOrigin(t.agent.patch(t.url(`${t.ws}/records`))).send({
      records: [{ ...records[0], rows: [["Q2"]] }],
    });
    expect(invalid.status).toBe(400);

    chatReply = { reply: "Done", changes: { files: [{ fileName: "QuoteService.cls", content: "public class QuoteService { }" }] } };
    await t.chat("code");
    expect((await ProjectGeneratedArtifact.findById(t.artifact._id))!.version).toBe(2);

    await t.post(`${t.ws}/tests/generate`);
    const tests = (await t.settle("tests")).tests;
    expect(tests.map((item) => item.status)).toEqual(["passed", "failed"]);

    chatReply = { reply: "Added", changes: { scenarios: [...scenarios, { ...scenarios[0], title: "Another" }] } };
    const edited = (await t.chat("tests")).tests;
    expect(edited.map((item) => item.status)).toEqual(["passed", "failed", "not_run"]);

    await t.post(`${t.ws}/tests/run`, { scenarioIds: [edited[2]!.id] });
    expect((await t.settle("tests")).tests[2]!.status).toBe("passed");
    const removed = await withOrigin(t.agent.delete(t.url(`${t.ws}/tests/${edited[2]!.id}`)));
    expect(removed.body.data.workspace.tests).toHaveLength(2);

    const done = await t.post(`${t.storyPath}/completion`, { completed: true });
    expect(done.body.data.story.completedAt).toBeTruthy();
    expect((await t.post(`${t.ws}/tests/run`)).status).toBe(409);
    const reopened = await t.post(`${t.storyPath}/completion`, { completed: false });
    expect(reopened.body.data.story.completedAt).toBeUndefined();

    await withOrigin(t.agent.delete(t.url(t.storyPath)));
    expect(await StoryWorkspace.countDocuments()).toBe(0);
  });

  it("hides the workspace from other users", async () => {
    const t = await setup("approved");
    const other = request.agent(t.app);
    await registerAndLogin(other, "other");
    expect((await other.get(t.url(t.ws))).status).toBeGreaterThanOrEqual(403);
  });
});
