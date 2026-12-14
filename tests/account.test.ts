import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { Session } from "../src/modules/auth/session.model.js";
import { PasswordReset } from "../src/modules/auth/password-reset.model.js";
import { User } from "../src/modules/users/user.model.js";
import { hashSecurityToken } from "../src/utils/security-token.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import {
  createTestApp,
  registerAndLogin,
  verifyRegisteredUserFromResponse,
  withOrigin,
} from "./helpers.js";

describe("account management", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  it("requests password reset without revealing account existence", async () => {
    const app = createTestApp();
    const response = await withOrigin(
      request(app).post("/api/auth/forgot-password"),
    ).send({ email: "missing@highrev.test" });

    expect(response.status).toBe(200);
    expect(response.body.message).toContain("If an account exists");
  });

  it("resets password and revokes sessions", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "reset");

    const user = await User.findOne({ email: "user-reset@highrev.test" });
    const rawToken = "test-reset-token-for-suite";
    await PasswordReset.create({
      userId: user?._id,
      tokenHash: hashSecurityToken(rawToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    const reset = await withOrigin(
      request(app).post("/api/auth/reset-password"),
    ).send({ token: rawToken, password: "NewStr0ngPass!" });

    expect(reset.status).toBe(200);

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(401);

    const login = await withOrigin(agent.post("/api/auth/login")).send({
      email: "user-reset@highrev.test",
      password: "NewStr0ngPass!",
    });
    expect(login.status).toBe(200);
  });

  it("updates profile name and changes password", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "profile");

    const patch = await withOrigin(agent.patch("/api/auth/me")).send({
      fullName: "Profile Updated",
    });
    expect(patch.status).toBe(200);
    expect(patch.body.data.user.fullName).toBe("Profile Updated");

    const password = await withOrigin(agent.post("/api/auth/me/change-password")).send({
      currentPassword: "Str0ngPass!",
      newPassword: "AnotherStr0ng1!",
    });
    expect(password.status).toBe(200);

    const sessions = await Session.find({ userId: patch.body.data.user.id });
    expect(sessions.length).toBeLessThanOrEqual(1);
  });

  it("rejects workspace creation until email is verified", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    const registered = await withOrigin(agent.post("/api/auth/register")).send({
      fullName: "Unverified",
      email: "unverified@highrev.test",
      password: "Str0ngPass!",
    });
    await withOrigin(agent.post("/api/auth/login")).send({
      email: "unverified@highrev.test",
      password: "Str0ngPass!",
    });

    expect(registered.body.data.verificationToken).toBeTruthy();

    const workspace = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Blocked",
    });
    expect(workspace.status).toBe(403);

    await verifyRegisteredUserFromResponse(agent, registered);
    const workspaceAfter = await withOrigin(agent.post("/api/workspaces")).send({
      name: "Allowed",
    });
    expect(workspaceAfter.status).toBe(201);
  });
});