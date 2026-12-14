import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { User } from "../src/modules/users/user.model.js";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { WorkspaceInvitation } from "../src/modules/workspaces/workspace-invitation.model.js";
import { hashInvitationToken } from "../src/utils/invitation-token.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import {
  createTestApp,
  registerAndLogin,
  verifyRegisteredUserFromResponse,
  withOrigin,
} from "./helpers.js";

describe("workspace invitations and roles", () => {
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

  it("creates an invitation with token for admins", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "invite-admin");
    const workspaceId = await createWorkspace(agent, "Invite WS");

    const response = await withOrigin(
      agent.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "new-user@highrev.test", role: "member" });

    expect(response.status).toBe(201);
    expect(response.body.data.token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(response.body.data.invitation.email).toBe("new-user@highrev.test");
    expect(response.body.data.emailSent).toBe(true);

    const members = await agent.get(`/api/workspaces/${workspaceId}/members`);
    expect(members.status).toBe(200);
    const pending = members.body.data.members.find(
      (row: { email: string; membershipStatus: string }) =>
        row.email === "new-user@highrev.test",
    );
    expect(pending?.membershipStatus).toBe("pending");
  });

  it("prevents duplicate active invitations", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "invite-dup");
    const workspaceId = await createWorkspace(agent, "Dup Invite");

    await withOrigin(agent.post(`/api/workspaces/${workspaceId}/invitations`)).send({
      email: "dup@highrev.test",
      role: "member",
    });

    const second = await withOrigin(
      agent.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "dup@highrev.test", role: "member" });

    expect(second.status).toBe(409);
  });

  it("accepts invitation when email matches authenticated user", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const invitee = request.agent(app);
    await registerAndLogin(owner, "invite-owner");
    await registerAndLogin(invitee, "invitee");
    const workspaceId = await createWorkspace(owner, "Accept WS");

    const inviteeUser = await User.findOne({ email: "user-invitee@highrev.test" });
    const created = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: inviteeUser!.email, role: "admin" });

    const token = created.body.data.token as string;
    const accept = await withOrigin(
      invitee.post("/api/workspaces/invitations/accept"),
    ).send({ token });

    expect(accept.status).toBe(200);
    expect(accept.body.data.workspaceId).toBe(workspaceId);
    expect(accept.body.data.role).toBe("admin");

    const me = await invitee.get("/api/auth/me");
    expect(me.body.data.workspaces.some((w: { workspaceId: string }) => w.workspaceId === workspaceId)).toBe(
      true,
    );
  });

  it("returns invitation preview by token", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    await registerAndLogin(owner, "preview-owner");
    const workspaceId = await createWorkspace(owner, "Preview WS");

    const created = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "preview-user@highrev.test", role: "admin" });

    const token = created.body.data.token as string;
    const preview = await request(app)
      .get("/api/workspaces/invitations/preview")
      .query({ token });

    expect(preview.status).toBe(200);
    expect(preview.body.data.preview.workspaceName).toBe("Preview WS");
    expect(preview.body.data.preview.invitedEmail).toBe("preview-user@highrev.test");
    expect(preview.body.data.preview.roleLabel).toBe("Admin");
    expect(preview.body.data.preview.actionable).toBe(true);
    expect(preview.body.data.preview.accountExists).toBe(false);
  });

  it("rejects invitation acceptance for wrong email", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const outsider = request.agent(app);
    await registerAndLogin(owner, "wrong-email-owner");
    await registerAndLogin(outsider, "wrong-email-outsider");
    const workspaceId = await createWorkspace(owner, "Wrong Email");

    const created = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "someone-else@highrev.test", role: "member" });

    const response = await withOrigin(
      outsider.post("/api/workspaces/invitations/accept"),
    ).send({ token: created.body.data.token });

    expect(response.status).toBe(403);
    expect(response.body.message).toContain("someone-else@highrev.test");
  });

  async function registerWithoutEmailVerification(
    agent: request.SuperAgentTest,
    suffix: string,
  ) {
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

  it("blocks accept until email is verified", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const invitee = request.agent(app);
    await registerAndLogin(owner, "verify-owner");
    const inviteePayload = await registerWithoutEmailVerification(
      invitee,
      "verify-invitee",
    );
    const workspaceId = await createWorkspace(owner, "Verify Accept");

    const created = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: inviteePayload.email, role: "member" });

    const accept = await withOrigin(
      invitee.post("/api/workspaces/invitations/accept"),
    ).send({ token: created.body.data.token });

    expect(accept.status).toBe(403);
    expect(accept.body.message).toContain("verify your email");
  });

  it("rejects expired invitations", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const invitee = request.agent(app);
    await registerAndLogin(owner, "expired-owner");
    await registerAndLogin(invitee, "expired-invitee");
    const workspaceId = await createWorkspace(owner, "Expired");

    const token = "expired-invite-token-value-012345";
    const inviteeUser = await User.findOne({ email: "user-expired-invitee@highrev.test" });
    await WorkspaceInvitation.create({
      workspaceId,
      email: inviteeUser!.email,
      role: "member",
      tokenHash: hashInvitationToken(token),
      invitedBy: (await User.findOne({ email: "user-expired-owner@highrev.test" }))!._id,
      status: "pending",
      expiresAt: new Date(Date.now() - 60_000),
    });

    const response = await withOrigin(
      invitee.post("/api/workspaces/invitations/accept"),
    ).send({ token });

    expect(response.status).toBe(404);
  });

  it("revokes invitation for admins", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "revoke-admin");
    const workspaceId = await createWorkspace(agent, "Revoke");

    const created = await withOrigin(
      agent.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "revoke-me@highrev.test", role: "member" });

    const invitationId = created.body.data.invitation.id as string;
    const revoked = await withOrigin(
      agent.delete(`/api/workspaces/${workspaceId}/invitations/${invitationId}`),
    );
    expect(revoked.status).toBe(200);
    const stored = await WorkspaceInvitation.findById(invitationId);
    expect(stored?.status).toBe("revoked");
    expect(stored?.revokedAt).toBeTruthy();
  });

  it("updates member roles with hierarchy checks", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const member = request.agent(app);
    await registerAndLogin(owner, "role-owner");
    await registerAndLogin(member, "role-member");
    const workspaceId = await createWorkspace(owner, "Roles");

    const memberUser = await User.findOne({ email: "user-role-member@highrev.test" });
    await WorkspaceMembership.create({
      workspaceId,
      userId: memberUser!._id,
      role: "member",
      status: "active",
      joinedAt: new Date(),
    });

    const promote = await withOrigin(
      owner.patch(`/api/workspaces/${workspaceId}/members/${memberUser!._id.toString()}`),
    ).send({ role: "admin" });
    expect(promote.status).toBe(200);
    expect(promote.body.data.member.role).toBe("admin");

    const blocked = await withOrigin(
      member.patch(`/api/workspaces/${workspaceId}/members/${memberUser!._id.toString()}`),
    ).send({ role: "member" });
    expect(blocked.status).toBe(403);
  });

  it("prevents changing workspace owner role", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    await registerAndLogin(owner, "owner-protect");
    const workspaceId = await createWorkspace(owner, "Owner Protect");
    const ownerUser = await User.findOne({ email: "user-owner-protect@highrev.test" });

    const response = await withOrigin(
      owner.patch(`/api/workspaces/${workspaceId}/members/${ownerUser!._id.toString()}`),
    ).send({ role: "admin" });

    expect(response.status).toBe(403);
  });

  it("blocks members from managing invitations", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const member = request.agent(app);
    await registerAndLogin(owner, "invite-member-block-owner");
    await registerAndLogin(member, "invite-member-block-member");
    const workspaceId = await createWorkspace(owner, "Member Block");

    const memberUser = await User.findOne({
      email: "user-invite-member-block-member@highrev.test",
    });
    await WorkspaceMembership.create({
      workspaceId,
      userId: memberUser!._id,
      role: "member",
      status: "active",
      joinedAt: new Date(),
    });

    const response = await withOrigin(
      member.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "x@highrev.test", role: "member" });

    expect(response.status).toBe(403);
  });

  it("prevents cross-tenant workspace membership escalation", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const outsider = request.agent(app);
    await registerAndLogin(owner, "cross-tenant-owner");
    await registerAndLogin(outsider, "cross-tenant-outsider");
    const workspaceId = await createWorkspace(owner, "Cross Tenant");

    const response = await withOrigin(
      outsider.get(`/api/workspaces/${workspaceId}/members`),
    );
    expect(response.status).toBe(403);
  });

  it("rejects invalid invitation tokens", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "bad-token");
    const response = await withOrigin(
      agent.post("/api/workspaces/invitations/accept"),
    ).send({ token: "not-a-real-invitation-token" });
    expect(response.status).toBe(404);
  });

  it("blocks standalone workspace creation while invitation is pending", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const guest = request.agent(app);
    await registerAndLogin(owner, "block-ws-owner");
    const workspaceId = await createWorkspace(owner, "Block WS Owner");

    const inviteEmail = "blocked-ws@highrev.test";
    await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: inviteEmail, role: "member" });

    const password = "Str0ngPass!";
    const registered = await withOrigin(guest.post("/api/auth/register")).send({
      fullName: "Blocked Guest",
      email: inviteEmail,
      password,
      confirmPassword: password,
    });
    expect(registered.status).toBe(201);
    await verifyRegisteredUserFromResponse(guest, registered);
    await withOrigin(guest.post("/api/auth/login")).send({
      email: inviteEmail,
      password,
    });

    const blocked = await withOrigin(guest.post("/api/workspaces")).send({
      name: "Baba Personal",
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain("pending workspace invitation");

    const ownedByGuest = await Workspace.find({ name: "Baba Personal" });
    expect(ownedByGuest).toHaveLength(0);
  });

  it("accepts pending invitation by id into the inviter workspace only", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const guest = request.agent(app);
    await registerAndLogin(owner, "accept-id-owner");
    const guestPayload = await registerWithoutEmailVerification(guest, "accept-id-guest");
    const ownerWorkspaceId = await createWorkspace(owner, "John Team");

    const created = await withOrigin(
      owner.post(`/api/workspaces/${ownerWorkspaceId}/invitations`),
    ).send({ email: guestPayload.email, role: "member" });

    const invitationId = created.body.data.invitation.id as string;
    const guestUser = await User.findOne({ email: guestPayload.email });
    await User.updateOne({ _id: guestUser!._id }, { emailVerified: true });

    const beforeWorkspaces = await Workspace.find({ ownerId: guestUser!._id });
    expect(beforeWorkspaces).toHaveLength(0);

    const accepted = await withOrigin(
      guest.post("/api/workspaces/invitations/accept-pending"),
    ).send({ invitationId });

    expect(accepted.status).toBe(200);
    expect(accepted.body.data.workspaceId).toBe(ownerWorkspaceId);

    const afterWorkspaces = await Workspace.find({ ownerId: guestUser!._id });
    expect(afterWorkspaces).toHaveLength(0);

    const membership = await WorkspaceMembership.findOne({
      workspaceId: ownerWorkspaceId,
      userId: guestUser!._id,
      status: "active",
    });
    expect(membership?.role).toBe("member");
  });

  it("registers from invitation, verifies email, and joins inviter workspace", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    await registerAndLogin(owner, "invite-register-owner");
    const workspaceId = await createWorkspace(owner, "Invite Register");

    const created = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: "brand-new@highrev.test", role: "member" });

    const token = created.body.data.token as string;
    const guest = request.agent(app);
    const registered = await withOrigin(
      guest.post("/api/workspaces/invitations/register"),
    ).send({
      token,
      password: "Str0ngPass!",
      confirmPassword: "Str0ngPass!",
    });

    expect(registered.status).toBe(201);
    expect(registered.body.data.user.email).toBe("brand-new@highrev.test");
    expect(registered.body.data.user.emailVerified).toBe(true);
    expect(registered.body.data.workspaceId).toBe(workspaceId);

    const storedInvite = await WorkspaceInvitation.findById(
      created.body.data.invitation.id,
    );
    expect(storedInvite?.status).toBe("accepted");

    const user = await User.findOne({ email: "brand-new@highrev.test" }).select(
      "+passwordHash",
    );
    expect(user?.passwordHash).toBeTruthy();
    expect(user?.emailVerified).toBe(true);

    const ownedByGuest = await Workspace.find({ ownerId: user!._id });
    expect(ownedByGuest).toHaveLength(0);

    const membership = await WorkspaceMembership.findOne({
      workspaceId,
      userId: user!._id,
      status: "active",
    });
    expect(membership?.role).toBe("member");
  });

  it("declines invitation for matching user", async () => {
    const app = createTestApp();
    const owner = request.agent(app);
    const invitee = request.agent(app);
    await registerAndLogin(owner, "decline-owner");
    await registerAndLogin(invitee, "decline-invitee");
    const workspaceId = await createWorkspace(owner, "Decline");

    const inviteeUser = await User.findOne({ email: "user-decline-invitee@highrev.test" });
    const created = await withOrigin(
      owner.post(`/api/workspaces/${workspaceId}/invitations`),
    ).send({ email: inviteeUser!.email, role: "member" });

    const declined = await withOrigin(
      invitee.post("/api/workspaces/invitations/decline"),
    ).send({ token: created.body.data.token });

    expect(declined.status).toBe(200);
    const stored = await WorkspaceInvitation.findById(created.body.data.invitation.id);
    expect(stored?.status).toBe("declined");
  });
});