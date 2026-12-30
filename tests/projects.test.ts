import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Project } from "../src/modules/projects/project.model.js";
import {
  createMemoryProjectDocumentStorage,
  type ProjectDocumentStorage,
} from "../src/modules/projects/project-document-storage.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";

function pdfBuffer(): Buffer {
  return Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n");
}

function txtBuffer(content = "Describe the CPQ rollout"): Buffer {
  return Buffer.from(content, "utf8");
}

function pngBuffer(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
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

describe("projects API", () => {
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

  it("creates a project with documents and persists metadata without file bytes", async () => {
    const { storage } = trackedStorage();
    const app = createTestApp(() => "connected", { projectDocumentStorage: storage });
    const agent = request.agent(app);
    await registerAndLogin(agent, "owner-proj");
    const workspaceId = await createWorkspace(agent, "Projects Workspace");

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "  CPQ Rollout  ")
      .field("projectPrompt", "  Implement CPQ for subscriptions.  ")
      .attach("documents", pdfBuffer(), {
        filename: "brief.pdf",
        contentType: "application/pdf",
      })
      .attach("documents", txtBuffer(), {
        filename: "notes.txt",
        contentType: "text/plain",
      });

    expect(response.status).toBe(201);
    expect(response.body.data.project.projectName).toBe("CPQ Rollout");
    expect(response.body.data.project.projectPrompt).toBe(
      "Implement CPQ for subscriptions.",
    );
    expect(response.body.data.project.documentCount).toBe(2);
    expect(response.body.data.project.documents).toHaveLength(2);
    expect(response.body.data.project.documents[0].storageKey).toBeUndefined();
    expect(response.body.data.project.createdBy.fullName).toBe("User owner-proj");

    const persisted = await Project.findById(response.body.data.project.id);
    expect(persisted).toBeTruthy();
    expect(persisted?.documents).toHaveLength(2);
    expect(persisted?.documents[0]?.storageKey).toMatch(/\.pdf$/);
    expect(JSON.stringify(persisted?.toObject())).not.toContain("%PDF");
  });

  it("rejects missing required fields", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "required");
    const workspaceId = await createWorkspace(agent, "Required Fields");

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    ).send({
      projectName: "   ",
      projectPrompt: "",
    });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it("rejects invalid file types", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "badtype");
    const workspaceId = await createWorkspace(agent, "Bad Type");

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "Unsafe")
      .field("projectPrompt", "Should reject this file")
      .attach("documents", pngBuffer(), {
        filename: "logo.png",
        contentType: "image/png",
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/unsupported file type/i);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("rejects mismatched signatures even when the extension looks valid", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "mismatch");
    const workspaceId = await createWorkspace(agent, "Mismatch");

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "Fake PDF")
      .field("projectPrompt", "Pretend this is a PDF")
      .attach("documents", txtBuffer(), {
        filename: "fake.pdf",
        contentType: "application/pdf",
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/not a valid PDF/i);
  });

  it("rejects files that exceed the configured size limit", async () => {
    const app = createTestApp(() => "connected", {
      envOverrides: { PROJECT_MAX_FILE_BYTES: "64" },
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "toobig");
    const workspaceId = await createWorkspace(agent, "Too Big");

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "Oversized")
      .field("projectPrompt", "This file is too large")
      .attach("documents", Buffer.alloc(200, 65), {
        filename: "too-big.txt",
        contentType: "text/plain",
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/smaller|file/i);
  });

  it("accepts multiple valid documents", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "multi");
    const workspaceId = await createWorkspace(agent, "Multi Docs");

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "Multi")
      .field("projectPrompt", "Several source documents")
      .attach("documents", pdfBuffer(), {
        filename: "a.pdf",
        contentType: "application/pdf",
      })
      .attach("documents", txtBuffer("second"), {
        filename: "b.txt",
        contentType: "text/plain",
      });

    expect(response.status).toBe(201);
    expect(response.body.data.project.documents.map((doc: { originalName: string }) => doc.originalName)).toEqual(
      ["a.pdf", "b.txt"],
    );
  });

  it("lists only projects for the current workspace", async () => {
    const app = createTestApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, "lista");
    await registerAndLogin(agentB, "listb");
    const workspaceA = await createWorkspace(agentA, "Workspace A");
    const workspaceB = await createWorkspace(agentB, "Workspace B");

    await withOrigin(agentA.post(`/api/projects?workspaceId=${workspaceA}`)).send({
      projectName: "Alpha",
      projectPrompt: "A project",
    });
    await withOrigin(agentB.post(`/api/projects?workspaceId=${workspaceB}`)).send({
      projectName: "Beta",
      projectPrompt: "B project",
    });

    const listed = await agentA.get(`/api/projects?workspaceId=${workspaceA}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.projects).toHaveLength(1);
    expect(listed.body.data.projects[0].projectName).toBe("Alpha");
  });

  it("blocks access from another workspace member", async () => {
    const app = createTestApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, "iso-a");
    await registerAndLogin(agentB, "iso-b");
    const workspaceA = await createWorkspace(agentA, "Private A");
    const workspaceB = await createWorkspace(agentB, "Private B");

    const created = await withOrigin(
      agentA.post(`/api/projects?workspaceId=${workspaceA}`),
    ).send({
      projectName: "Secret",
      projectPrompt: "Do not share",
    });
    const projectId = created.body.data.project.id as string;

    const foreignWorkspace = await agentB.get(
      `/api/projects/${projectId}?workspaceId=${workspaceA}`,
    );
    expect(foreignWorkspace.status).toBe(403);

    const wrongWorkspace = await agentB.get(
      `/api/projects/${projectId}?workspaceId=${workspaceB}`,
    );
    expect(wrongWorkspace.status).toBe(404);
  });

  it("rejects unauthenticated access", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/projects?workspaceId=ws-1");
    expect(response.status).toBe(401);
  });

  it("cleans up stored files when project persistence fails", async () => {
    const { storage, remainingKeys } = trackedStorage();
    const app = createTestApp(() => "connected", { projectDocumentStorage: storage });
    const agent = request.agent(app);
    await registerAndLogin(agent, "cleanup");
    const workspaceId = await createWorkspace(agent, "Cleanup");

    vi.spyOn(Project, "create").mockRejectedValueOnce(new Error("write failed"));

    const response = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "Cleanup")
      .field("projectPrompt", "Should not persist")
      .attach("documents", pdfBuffer(), {
        filename: "brief.pdf",
        contentType: "application/pdf",
      });

    expect(response.status).toBe(500);
    expect(remainingKeys()).toEqual([]);
    expect(await Project.countDocuments()).toBe(0);
  });

  it("downloads documents only through authenticated project access", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    const outsider = request.agent(app);
    await registerAndLogin(agent, "downloader");
    await registerAndLogin(outsider, "outsider-dl");
    const workspaceId = await createWorkspace(agent, "Download WS");

    const created = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    )
      .field("projectName", "Downloadable")
      .field("projectPrompt", "Has a file")
      .attach("documents", txtBuffer("secure notes"), {
        filename: "notes.txt",
        contentType: "text/plain",
      });

    const projectId = created.body.data.project.id as string;
    const documentId = created.body.data.project.documents[0].id as string;

    const download = await agent.get(
      `/api/projects/${projectId}/documents/${documentId}?workspaceId=${workspaceId}`,
    );
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toMatch(/notes\.txt/);
    expect(download.text).toContain("secure notes");

    const denied = await outsider.get(
      `/api/projects/${projectId}/documents/${documentId}?workspaceId=${workspaceId}`,
    );
    expect(denied.status).toBe(403);
  });

  it("adds and removes documents on an existing project", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "docs-edit");
    const workspaceId = await createWorkspace(agent, "Docs Edit");

    const created = await withOrigin(
      agent.post(`/api/projects?workspaceId=${workspaceId}`),
    ).send({
      projectName: "Editable",
      projectPrompt: "Has files later",
    });
    const projectId = created.body.data.project.id as string;

    const uploaded = await withOrigin(
      agent.post(`/api/projects/${projectId}/documents?workspaceId=${workspaceId}`),
    ).attach("documents", txtBuffer("more notes"), {
      filename: "extra.txt",
      contentType: "text/plain",
    });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.data.project.documents).toHaveLength(1);
    const documentId = uploaded.body.data.project.documents[0].id as string;

    const removed = await withOrigin(
      agent.delete(
        `/api/projects/${projectId}/documents/${documentId}?workspaceId=${workspaceId}`,
      ),
    );
    expect(removed.status).toBe(200);
    expect(removed.body.data.project.documents).toHaveLength(0);
  });
});
