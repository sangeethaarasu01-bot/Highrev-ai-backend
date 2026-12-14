import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";

describe("workspace member lifecycle", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  async function createWorkspace(agent: request.SuperAgentTest, name: string) {
    const created = await withOrigin(agent.post("/api/workspaces")).send({ name });
    return created.body.data.workspace.id as string;
  }

  it("removes a member and blocks admin from removing another admin", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const admin = request.agent(app);
    const member = request.agent(app);

    await registerAndLogin(owner, "owner-remove");
    await registerAndLogin(admin, "admin-remove");
    await registerAndLogin(member, "member-remove");

    const workspaceId = await createWorkspace(owner, "Remove WS");

    const inviteAdmin = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "user-admin-remove@highrev.test", role: "admin" });
    await withOrigin(
      admin.post("/api/workspaces/invitations/accept"),
    ).send({ token: inviteAdmin.body.data.token });

    const inviteMember = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "user-member-remove@highrev.test", role: "member" });
    await withOrigin(
      member.post("/api/workspaces/invitations/accept"),
    ).send({ token: inviteMember.body.data.token });

    const memberUser = await member.get("/api/auth/me");
    const memberUserId = memberUser.body.data.user.id as string;

    const removed = await withOrigin(
      owner.delete(`/api/workspaces/${workspaceId}/members/${memberUserId}`),
    );
    expect(removed.status).toBe(200);

    const membership = await WorkspaceMembership.findOne({
      workspaceId,
      userId: memberUserId,
    });
    expect(membership?.status).toBe("inactive");
    expect(membership?.removedAt).toBeTruthy();
    expect(membership?.removedByUserId?.toString()).toBe(
      (await owner.get("/api/auth/me")).body.data.user.id,
    );

    const members = await owner.get(`/api/workspaces/${workspaceId}/members`);
    expect(members.body.data.members.some(
      (row: { userId: string; membershipStatus: string }) =>
        row.userId === memberUserId && row.membershipStatus === "inactive",
    )).toBe(true);

    const adminPeer = request.agent(app);
    await registerAndLogin(adminPeer, "admin-peer-remove");
    const inviteAdminPeer = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "user-admin-peer-remove@highrev.test", role: "admin" });
    await withOrigin(
      adminPeer.post("/api/workspaces/invitations/accept"),
    ).send({ token: inviteAdminPeer.body.data.token });

    const adminPeerMe = await adminPeer.get("/api/auth/me");
    const adminPeerUserId = adminPeerMe.body.data.user.id as string;

    const blocked = await withOrigin(
      admin.delete(`/api/workspaces/${workspaceId}/members/${adminPeerUserId}`),
    );
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toContain("Insufficient workspace permissions");
  });

  it("transfers ownership to another member", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const target = request.agent(app);
    await registerAndLogin(owner, "xfer-owner");
    await registerAndLogin(target, "xfer-target");
    const workspaceId = await createWorkspace(owner, "Transfer WS");

    const invite = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "user-xfer-target@highrev.test", role: "admin" });
    await withOrigin(
      target.post("/api/workspaces/invitations/accept"),
    ).send({ token: invite.body.data.token });

    const targetMe = await target.get("/api/auth/me");
    const targetUserId = targetMe.body.data.user.id as string;

    const transfer = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/transfer-ownership`),
    ).send({ newOwnerUserId: targetUserId });
    expect(transfer.status).toBe(200);

    const members = await owner.get(`/api/workspaces/${workspaceId}/members`);
    const oldOwner = members.body.data.members.find(
      (row: { email: string }) => row.email === "user-xfer-owner@highrev.test",
    );
    const newOwner = members.body.data.members.find(
      (row: { email: string }) => row.email === "user-xfer-target@highrev.test",
    );
    expect(oldOwner.role).toBe("admin");
    expect(newOwner.role).toBe("owner");
  });
});