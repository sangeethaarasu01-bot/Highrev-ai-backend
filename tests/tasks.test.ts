import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Task } from "../src/modules/tasks/task.model.js";
import {
  createMemoryProjectDocumentStorage,
  type ProjectDocumentStorage,
} from "../src/modules/projects/project-document-storage.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";

function txtBuffer(content = "Build the orphan call logs flow"): Buffer {
  return Buffer.from(content, "utf8");
}

function trackedStorage(): {
  storage: ProjectDocumentStorage;
  remainingKeys: () => string[];
} {
  const inner = createMemoryProjectDocumentStorage();
  const keys = new Set<string>();
  return {
    remainingKeys: () => [...keys],
    storage: {
      async store(input) {
        const stored = await inner.store(input);
        keys.add(stored.storageKey);
        return stored;
      },
      read: (storageKey) => inner.read(storageKey),
      async remove(storageKey) {
        await inner.remove(storageKey);
        keys.delete(storageKey);
      },
    },
  };
}

async function createWorkspace(
  agent: request.SuperAgentTest,
  name: string,
): Promise<string> {
  const response = await withOrigin(agent.post("/api/workspaces")).send({ name });
  expect(response.status).toBe(201);
  return response.body.data.workspace.id as string;
}

describe("tasks API", () => {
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

  it("creates a task with documents and lists it for the workspace", async () => {
    const { storage } = trackedStorage();
    const app = createTestApp(() => "connected", { projectDocumentStorage: storage });
    const agent = request.agent(app);
    await registerAndLogin(agent, "owner-task");
    const workspaceId = await createWorkspace(agent, "Tasks Workspace");

    const created = await withOrigin(agent.post(`/api/tasks?workspaceId=${workspaceId}`))
      .field("title", "  Build Link Orphan Call Logs  ")
      .field("prompt", "  Create an after-save flow for orphan call logs.  ")
      .attach("documents", txtBuffer(), {
        filename: "Auto-Link Call Log to Case Flow.txt",
        contentType: "text/plain",
      });

    expect(created.status).toBe(201);
    expect(created.body.data.task.title).toBe("Build Link Orphan Call Logs");
    expect(created.body.data.task.prompt).toBe(
      "Create an after-save flow for orphan call logs.",
    );
    expect(created.body.data.task.status).toBe("draft");
    expect(created.body.data.task.statusLabel).toBe("Draft");
    expect(created.body.data.task.source).toBe("Auto-Link Call Log to Case Flow");
    expect(created.body.data.task.documentCount).toBe(1);
    expect(created.body.data.task.documents[0].storageKey).toBeUndefined();
    expect(created.body.data.task.createdBy.fullName).toBe("User owner-task");
    expect(created.body.data.task.updatedBy.fullName).toBe("User owner-task");

    const persisted = await Task.findById(created.body.data.task.id);
    expect(persisted).toBeTruthy();
    expect(persisted?.documents).toHaveLength(1);
    expect(JSON.stringify(persisted?.toObject())).not.toContain("Build the orphan");

    const listed = await agent.get(`/api/tasks?workspaceId=${workspaceId}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.tasks).toHaveLength(1);
    expect(listed.body.data.tasks[0].id).toBe(created.body.data.task.id);
  });

  it("rejects missing required fields", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "task-required");
    const workspaceId = await createWorkspace(agent, "Required Task Fields");

    const response = await withOrigin(
      agent.post(`/api/tasks?workspaceId=${workspaceId}`),
    ).send({
      title: "   ",
      prompt: "",
    });

    expect(response.status).toBe(400);
  });

  it("filters tasks by search text and status", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "task-filter");
    const workspaceId = await createWorkspace(agent, "Filter Tasks");

    await withOrigin(agent.post(`/api/tasks?workspaceId=${workspaceId}`)).send({
      title: "Deploy Email Preferences",
      prompt: "Move the site config to UAT 2.",
    });
    await withOrigin(agent.post(`/api/tasks?workspaceId=${workspaceId}`)).send({
      title: "Force Standard record type",
      prompt: "Update CONCOR Lead Form grant access.",
    });

    const searched = await agent.get(
      `/api/tasks?workspaceId=${workspaceId}&search=email`,
    );
    expect(searched.status).toBe(200);
    expect(searched.body.data.tasks).toHaveLength(1);
    expect(searched.body.data.tasks[0].title).toBe("Deploy Email Preferences");

    const drafts = await agent.get(
      `/api/tasks?workspaceId=${workspaceId}&status=draft`,
    );
    expect(drafts.status).toBe(200);
    expect(drafts.body.data.tasks).toHaveLength(2);

    const testing = await agent.get(
      `/api/tasks?workspaceId=${workspaceId}&status=testing`,
    );
    expect(testing.status).toBe(200);
    expect(testing.body.data.tasks).toHaveLength(0);
  });

  it("deletes a task and its stored documents", async () => {
    const tracked = trackedStorage();
    const app = createTestApp(() => "connected", {
      projectDocumentStorage: tracked.storage,
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "task-delete");
    const workspaceId = await createWorkspace(agent, "Delete Tasks");

    const created = await withOrigin(agent.post(`/api/tasks?workspaceId=${workspaceId}`))
      .field("title", "Capture CC/BCC addresses")
      .field("prompt", "Send user-entered addresses on customer visit emails.")
      .attach("documents", txtBuffer("cc bcc"), {
        filename: "notes.txt",
        contentType: "text/plain",
      });
    expect(created.status).toBe(201);
    expect(tracked.remainingKeys()).toHaveLength(1);

    const deleted = await withOrigin(
      agent.delete(`/api/tasks/${created.body.data.task.id}?workspaceId=${workspaceId}`),
    );
    expect(deleted.status).toBe(200);
    expect(await Task.findById(created.body.data.task.id)).toBeNull();
    expect(tracked.remainingKeys()).toHaveLength(0);
  });

  it("does not leak tasks across workspaces", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    await registerAndLogin(owner, "task-owner");
    const workspaceId = await createWorkspace(owner, "Owner Tasks");
    const created = await withOrigin(owner.post(`/api/tasks?workspaceId=${workspaceId}`)).send({
      title: "Private task",
      prompt: "Keep this inside the workspace.",
    });
    expect(created.status).toBe(201);

    const outsider = request.agent(app);
    await registerAndLogin(outsider, "task-outsider");
    const otherWorkspaceId = await createWorkspace(outsider, "Outsider Tasks");

    const leakedList = await outsider.get(`/api/tasks?workspaceId=${workspaceId}`);
    expect(leakedList.status).toBe(403);

    const leakedGet = await outsider.get(
      `/api/tasks/${created.body.data.task.id}?workspaceId=${otherWorkspaceId}`,
    );
    expect(leakedGet.status).toBe(404);
  });
});
