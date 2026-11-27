import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { User } from "../src/modules/users/user.model.js";
import argon2 from "argon2";
import { assertSessionStoresOnlyHashedToken } from "../src/modules/auth/session.service.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, withOrigin, FRONTEND_ORIGIN } from "./helpers.js";

describe("security controls", () => {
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
    fullName: "Security Tester",
    email: "security@highrev.test",
    password: "Str0ngPass!",
  };

  it("stores passwords as Argon2id hashes", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);

    const user = await User.findOne({ email: "security@highrev.test" }).select(
      "+passwordHash",
    );
    expect(user?.passwordHash).toBeTruthy();
    expect(user?.passwordHash).not.toBe(registerPayload.password);
    await expect(
      argon2.verify(user?.passwordHash ?? "", registerPayload.password),
    ).resolves.toBe(true);
  });

  it("never returns password hashes in API responses", async () => {
    const app = createTestApp();
    const response = await withOrigin(
      request(app).post("/api/auth/register"),
    ).send(registerPayload);

    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    expect(JSON.stringify(response.body)).not.toContain(registerPayload.password);
  });

  it("stores only hashed session tokens in the database", async () => {
    const app = createTestApp();
    const agent = request.agent(app);
    await withOrigin(agent.post("/api/auth/register")).send(registerPayload);
    const login = await withOrigin(agent.post("/api/auth/login")).send({
      email: registerPayload.email,
      password: registerPayload.password,
    });

    const cookieHeader = login.headers["set-cookie"]?.[0] ?? "";
    const tokenMatch = /highrev_session=([^;]+)/.exec(cookieHeader);
    const token = tokenMatch?.[1] ? decodeURIComponent(tokenMatch[1]) : "";
    expect(token).toBeTruthy();
    await expect(assertSessionStoresOnlyHashedToken(token)).resolves.toBe(true);
  });

  it("sets secure authentication cookie attributes", async () => {
    const app = createTestApp();
    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);
    const login = await withOrigin(request(app).post("/api/auth/login")).send({
      email: registerPayload.email,
      password: registerPayload.password,
    });

    const cookieHeader = login.headers["set-cookie"]?.[0] ?? "";
    expect(cookieHeader).toContain("HttpOnly");
    expect(cookieHeader.toLowerCase()).toContain("samesite=lax");
  });

  it("enforces rate limiting", async () => {
    const app = createTestApp(() => "connected", {
      NODE_ENV: "development",
      RATE_LIMIT_REGISTER_MAX: "2",
    });

    await withOrigin(request(app).post("/api/auth/register")).send(registerPayload);
    await withOrigin(request(app).post("/api/auth/register")).send({
      ...registerPayload,
      email: "second@highrev.test",
    });

    const limited = await withOrigin(request(app).post("/api/auth/register")).send({
      ...registerPayload,
      email: "third@highrev.test",
    });

    expect(limited.status).toBe(429);
    expect(limited.body.message).toContain("Too many requests");
  });

  it("rejects mutating requests with invalid origin", async () => {
    const app = createTestApp(() => "connected", { NODE_ENV: "development" });
    const response = await request(app)
      .post("/api/auth/register")
      .set("Origin", "http://evil.example")
      .send(registerPayload);

    expect(response.status).toBe(403);
    expect(response.body.message).toBe("Origin validation failed");
  });

  it("allows mutating requests from configured frontend origin", async () => {
    const app = createTestApp(() => "connected", { NODE_ENV: "development" });
    const response = await request(app)
      .post("/api/auth/register")
      .set("Origin", FRONTEND_ORIGIN)
      .send(registerPayload);

    expect(response.status).toBe(201);
  });
});