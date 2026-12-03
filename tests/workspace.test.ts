import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { User } from "../src/modules/users/user.model.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, withOrigin } from "./helpers.js";

describe("workspace API", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  async function registerAndLogin(agent: request.SuperAgentTest, suffix: string) {
    const payload = {
      fullName: `User ${suffix}`,
      email: `user-${suffix}@highrev.test`,
      password: "Str0ngPass!",
    };
    await withOrigin(agent.post("/api/auth/register")).send(payload);
    await withOrigin(agent.post("/api/auth/login")).send({
      email: payload.email,
      password: payload.password,
    });
    return payload;
  }

  it("creates a workspace and assigns owner role", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "owner");

    const response = await withOrigin(agent.post("/api/workspaces")).send({
      name: "RevOps",
    });

    expect(response.status).toBe(201);
    expect(response.body.data.workspace.slug).toBe("revops");

    const user = await User.findOne({ email: "user-owner@highrev.test" });
    const membership = await WorkspaceMembership.findOne({
      userId: user?._id,
      role: "owner",
      status: "active",
    });
    expect(membership).toBeTruthy();
  });

  it("lists only the current user's workspaces", async () => {
    const app = createTestApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, "a");
    await registerAndLogin(agentB, "b");

    await withOrigin(agentA.post("/api/workspaces")).send({ name: "A Workspace" });
    await withOrigin(agentB.post("/api/workspaces")).send({ name: "B Workspace" });

    const response = await agentA.get("/api/workspaces");
    expect(response.status).toBe(200);
    expect(response.body.data.workspaces).toHaveLength(1);
    expect(response.body.data.workspaces[0].name).toBe("A Workspace");
  });

  it("retrieves workspace details for members", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "member");

    const created = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Detail Workspace",
    });

    const workspaceId = created.body.data.workspace.id as string;
    const response = await agent.get(`/api/workspaces/${workspaceId}`);
    expect(response.status).toBe(200);
    expect(response.body.data.workspace.name).toBe("Detail Workspace");
  });

  it("prevents non-members from accessing a workspace", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const outsider = request.agent(app);
    await registerAndLogin(owner, "owner-ws");
    await registerAndLogin(outsider, "outsider");

    const created = await withOrigin(owner.post("/api/workspaces")).send({
      name: "Private",
    });
    const workspaceId = created.body.data.workspace.id as string;

    const response = await outsider.get(`/api/workspaces/${workspaceId}`);
    expect(response.status).toBe(403);
  });

  it("handles duplicate slug generation", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "slug");

    const first = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Alpha Team",
    });
    const second = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Alpha Team",
    });

    expect(first.body.data.workspace.slug).toBe("alpha-team");
    expect(second.body.data.workspace.slug).toBe("alpha-team-1");
  });

  it("updates workspace name and description for admins", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "editor");

    const created = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Original",
      description: "Before",
    });
    const workspaceId = created.body.data.workspace.id as string;

    const response = await withOrigin(
      agent.patch(`/api/workspaces/${workspaceId}`),
    ).send({
      name: "Updated Name",
      description: "After",
    });

    expect(response.status).toBe(200);
    expect(response.body.data.workspace.name).toBe("Updated Name");
    expect(response.body.data.workspace.description).toBe("After");
  });

  it("prevents members from updating workspace settings", async () => {
    const app = createTestApp();
    const ownerAgent = request.agent(app);
    const memberAgent = request.agent(app);
    await registerAndLogin(ownerAgent, "update-owner");
    await registerAndLogin(memberAgent, "update-member");

    const created = await withOrigin(ownerAgent.post("/api/workspaces")).send({
      name: "Role Test",
    });
    const workspaceId = created.body.data.workspace.id as string;

    const ownerUser = await User.findOne({ email: "user-update-owner@highrev.test" });
    const memberUser = await User.findOne({ email: "user-update-member@highrev.test" });
    await WorkspaceMembership.create({
      workspaceId,
      userId: memberUser?._id,
      role: "member",
      status: "active",
      joinedAt: new Date(),
    });

    const response = await withOrigin(
      memberAgent.patch(`/api/workspaces/${workspaceId}`),
    ).send({ name: "Hijacked" });

    expect(response.status).toBe(403);

    const workspace = await Workspace.findById(workspaceId);
    expect(workspace?.name).toBe("Role Test");
    expect(ownerUser).toBeTruthy();
  });

  it("lists workspace members for members", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "members");

    const created = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Members WS",
    });
    const workspaceId = created.body.data.workspace.id as string;

    const response = await agent.get(`/api/workspaces/${workspaceId}/members`);
    expect(response.status).toBe(200);
    expect(response.body.data.members).toHaveLength(1);
    expect(response.body.data.members[0].role).toBe("owner");
  });

  it("deletes workspace for owners and blocks access afterward", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "delete-owner");

    const created = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Delete Me",
    });
    const workspaceId = created.body.data.workspace.id as string;

    const deleted = await withOrigin(
      agent.delete(`/api/workspaces/${workspaceId}`),
    );
    expect(deleted.status).toBe(200);

    const followUp = await agent.get(`/api/workspaces/${workspaceId}`);
    expect(followUp.status).toBe(403);

    const me = await agent.get("/api/auth/me");
    expect(me.body.data.workspaces).toHaveLength(0);
  });

  it("rejects unauthenticated workspace access", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/workspaces");
    expect(response.status).toBe(401);
  });

  it("rejects invalid create payloads", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "invalid");

    const response = await withOrigin(agent.post("/api/workspaces")).send({
      name: " ",
    });
    expect(response.status).toBe(400);
  });
});