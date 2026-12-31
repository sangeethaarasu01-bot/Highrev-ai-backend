import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { TestSuite } from "../src/modules/test-suites/test-suite.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";

function txtBuffer(content = "Payroll regression notes"): Buffer {
  return Buffer.from(content, "utf8");
}

async function createWorkspace(
  agent: request.SuperAgentTest,
  name: string,
): Promise<string> {
  const response = await withOrigin(agent.post("/api/workspaces")).send({ name });
  expect(response.status).toBe(201);
  return response.body.data.workspace.id as string;
}

const samplePrompt =
  "Create test scenarios for the payroll module. Cover salary calculations, tax deductions, and payslip generation.";

describe("test suites API", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
    vi.restoreAllMocks();
  });

  it("creates a test suite and lists it for the workspace", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "owner-suite");
    const workspaceId = await createWorkspace(agent, "Testing Workspace");

    const created = await withOrigin(
      agent.post(`/api/test-suites?workspaceId=${workspaceId}`),
    )
      .field("name", "  Customer facing chatbot testing  ")
      .field("prompt", `  ${samplePrompt}  `)
      .attach("documents", txtBuffer(), {
        filename: "payroll-notes.txt",
        contentType: "text/plain",
      });

    expect(created.status).toBe(201);
    expect(created.body.data.testSuite.name).toBe("Customer facing chatbot testing");
    expect(created.body.data.testSuite.prompt).toBe(samplePrompt);
    expect(created.body.data.testSuite.testCaseCount).toBe(0);
    expect(created.body.data.testSuite.documentCount).toBe(1);
    expect(created.body.data.testSuite.documents[0].storageKey).toBeUndefined();
    expect(created.body.data.testSuite.lastRunAt).toBeNull();
    expect(created.body.data.testSuite.lastRunResult).toBeNull();
    expect(created.body.data.testSuite.createdBy.fullName).toBe("User owner-suite");

    const listed = await agent.get(`/api/test-suites?workspaceId=${workspaceId}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.testSuites).toHaveLength(1);
    expect(listed.body.data.testSuites[0].id).toBe(created.body.data.testSuite.id);
    expect(listed.body.data.pagination).toMatchObject({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it("rejects a missing test suite title or prompt", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "suite-required");
    const workspaceId = await createWorkspace(agent, "Required Suite Fields");

    const response = await withOrigin(
      agent.post(`/api/test-suites?workspaceId=${workspaceId}`),
    ).send({
      name: "   ",
      prompt: "",
    });

    expect(response.status).toBe(400);
  });

  it("filters test suites by search text and last run result", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "suite-filter");
    const workspaceId = await createWorkspace(agent, "Filter Suites");

    const chatbot = await withOrigin(
      agent.post(`/api/test-suites?workspaceId=${workspaceId}`),
    ).send({
      name: "Customer facing chatbot testing",
      prompt: samplePrompt,
    });
    await withOrigin(agent.post(`/api/test-suites?workspaceId=${workspaceId}`)).send({
      name: "Lead assignment regression",
      prompt: samplePrompt,
    });

    await TestSuite.updateOne(
      { _id: chatbot.body.data.testSuite.id },
      { lastRunAt: new Date("2026-12-30T10:00:00.000Z"), lastRunResult: "passed" },
    );

    const searched = await agent.get(
      `/api/test-suites?workspaceId=${workspaceId}&search=chatbot`,
    );
    expect(searched.status).toBe(200);
    expect(searched.body.data.testSuites).toHaveLength(1);
    expect(searched.body.data.testSuites[0].name).toBe("Customer facing chatbot testing");
    expect(searched.body.data.testSuites[0].lastRunResultLabel).toBe("Passed");

    const neverRun = await agent.get(
      `/api/test-suites?workspaceId=${workspaceId}&lastRunResult=never`,
    );
    expect(neverRun.status).toBe(200);
    expect(neverRun.body.data.testSuites).toHaveLength(1);
    expect(neverRun.body.data.testSuites[0].name).toBe("Lead assignment regression");

    const passed = await agent.get(
      `/api/test-suites?workspaceId=${workspaceId}&lastRunResult=passed`,
    );
    expect(passed.status).toBe(200);
    expect(passed.body.data.testSuites).toHaveLength(1);
    expect(passed.body.data.testSuites[0].name).toBe("Customer facing chatbot testing");
  });

  it("does not leak test suites across workspaces", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    await registerAndLogin(owner, "suite-owner");
    const workspaceId = await createWorkspace(owner, "Owner Suites");
    const created = await withOrigin(
      owner.post(`/api/test-suites?workspaceId=${workspaceId}`),
    ).send({
      name: "Private suite",
      prompt: samplePrompt,
    });
    expect(created.status).toBe(201);

    const outsider = request.agent(app);
    await registerAndLogin(outsider, "suite-outsider");
    const otherWorkspaceId = await createWorkspace(outsider, "Outsider Suites");

    const leakedList = await outsider.get(`/api/test-suites?workspaceId=${workspaceId}`);
    expect(leakedList.status).toBe(403);

    const leakedGet = await outsider.get(
      `/api/test-suites/${created.body.data.testSuite.id}?workspaceId=${otherWorkspaceId}`,
    );
    expect(leakedGet.status).toBe(404);
  });
});
