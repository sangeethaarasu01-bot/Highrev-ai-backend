import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { Session } from "../src/modules/auth/session.model.js";
import { User } from "../src/modules/users/user.model.js";
import {
  generateSessionToken,
  hashSessionToken,
} from "../src/utils/session-token.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, verifyRegisteredUserFromResponse, withOrigin } from "./helpers.js";

describe("authentication API", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  const registerPayload = {
    fullName: "Ada Lovelace",
    email: "ada@highrev.test",
    password: "Str0ngPass!",
  };

  it("registers a user successfully", async () => {
    const app = createTestApp();
    const response = await withOrigin(request(app).post("/api/auth/register")).send(
      registerPayload,
    );

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.user.email).toBe("ada@highrev.test");
    expect(response.body.data.user).not.toHaveProperty("passwordHash");
  });

  it("rejects duplicate email registration", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);
    const response = await withOrigin(request(app).post("/api/auth/register")).send(
      registerPayload,
    );

    expect(response.status).toBe(409);
    expect(response.body.success).toBe(false);
  });

  it("rejects invalid registration data", async () => {
    const app = createTestApp();
    const response = await withOrigin(request(app).post("/api/auth/register")).send({
      fullName: "A",
      email: "not-an-email",
      password: "short",
    });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  it("logs in successfully and sets a session cookie", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);

    const agent = request.agent(app);
    const response = await withOrigin(agent.post("/api/auth/login")).send({
      email: registerPayload.email,
      password: registerPayload.password,
    });

    expect(response.status).toBe(200);
    expect(response.body.data.user.email).toBe("ada@highrev.test");
    expect(response.headers["set-cookie"]?.[0]).toContain("HttpOnly");
  });

  it("rejects invalid credentials", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);

    const response = await withOrigin(request(app).post("/api/auth/login")).send({
      email: registerPayload.email,
      password: "WrongPassword!",
    });

    expect(response.status).toBe(401);
    expect(response.body.message).toBe("Invalid credentials");
  });

  it("rejects login for an unregistered email with the same generic message", async () => {
    const app = createTestApp();
    const response = await withOrigin(request(app).post("/api/auth/login")).send({
      email: "nobody@highrev.test",
      password: "Str0ngPass!",
    });

    expect(response.status).toBe(401);
    expect(response.body.message).toBe("Invalid credentials");
  });

  it("rejects inactive accounts with generic credentials message", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);
    await User.updateOne({ email: "ada@highrev.test" }, { isActive: false });

    const response = await withOrigin(request(app).post("/api/auth/login")).send({
      email: registerPayload.email,
      password: registerPayload.password,
    });

    expect(response.status).toBe(401);
    expect(response.body.message).toBe("Invalid credentials");
  });

  it("logs out and clears session", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await withOrigin(agent.post("/api/auth/register")).send(registerPayload);
    await withOrigin(agent.post("/api/auth/login")).send({
      email: registerPayload.email,
      password: registerPayload.password,
    });

    const response = await withOrigin(agent.post("/api/auth/logout"));
    expect(response.status).toBe(200);

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(401);
  });

  it("rejects expired sessions", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);
    const user = await User.findOne({ email: "ada@highrev.test" });
    const token = generateSessionToken();

    await Session.create({
      tokenHash: hashSessionToken(token),
      userId: user?._id,
      expiresAt: new Date(Date.now() - 60_000),
    });

    const response = await request(app)
      .get("/api/auth/me")
      .set("Cookie", `highrev_session=${token}`);

    expect(response.status).toBe(401);
  });

  it("blocks unauthenticated protected route", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/auth/me");
    expect(response.status).toBe(401);
  });

  it("returns profile and workspace memberships on /me", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    const registered = await withOrigin(agent.post("/api/auth/register")).send(
      registerPayload,
    );
    await verifyRegisteredUserFromResponse(agent, registered);
    await withOrigin(agent.post("/api/auth/login")).send({
      email: registerPayload.email,
      password: registerPayload.password,
    });
    await withOrigin(agent.post("/api/workspaces")).send({ name: "Core Team" });

    const response = await agent.get("/api/auth/me");
    expect(response.status).toBe(200);
    expect(response.body.data.workspaces).toHaveLength(1);
    expect(response.body.data.workspaces[0].role).toBe("owner");
  });
});