import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { User } from "../src/modules/users/user.model.js";
import { Session } from "../src/modules/auth/session.model.js";
import { createTestApp, withOrigin } from "./helpers.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import type { GoogleOAuthClient } from "../src/modules/auth/google-oauth.client.js";

function createMockGoogleClient(): GoogleOAuthClient {
  return {
    buildAuthorizationUrl: ({ state }) =>
      `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
    exchangeAuthorizationCode: vi.fn().mockResolvedValue({
      access_token: "google-access-token",
      expires_in: 3600,
      token_type: "Bearer",
    }),
    fetchUserInfo: vi.fn().mockResolvedValue({
      sub: "google-user-123",
      email: "google-user@example.com",
      email_verified: true,
      name: "Google User",
    }),
  };
}

describe("Google OAuth", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  it("redirects to Google authorization URL", async () => {
    const googleOAuthClient = createMockGoogleClient();
    const app = createTestApp(() => "connected", { googleOAuthClient });

    const response = await request(app)
      .get("/api/auth/google")
      .query({ returnTo: "/overview" })
      .expect(302);

    expect(response.headers.location).toContain("accounts.google.com");
    expect(response.headers.location).toContain("state=");
  });

  it("completes callback, sets session cookie, and redirects to frontend", async () => {
    const googleOAuthClient = createMockGoogleClient();
    const app = createTestApp(() => "connected", { googleOAuthClient });

    const start = await request(app)
      .get("/api/auth/google")
      .query({ returnTo: "/overview" })
      .expect(302);

    const startUrl = new URL(String(start.headers.location));
    const state = startUrl.searchParams.get("state");
    expect(state).toBeTruthy();

    const agent = request.agent(app);

    await agent.get("/api/auth/google/callback").query({ code: "test-auth-code", state }).expect(302);

    const me = await withOrigin(agent.get("/api/auth/me")).expect(200);

    expect(me.body.data.user.email).toBe("google-user@example.com");
  });

  it("redirects to login with an error when the user cancels Google OAuth", async () => {
    const app = createTestApp(() => "connected", {
      googleOAuthClient: createMockGoogleClient(),
    });

    const response = await request(app)
      .get("/api/auth/google/callback")
      .query({ error: "access_denied", error_description: "User denied access" })
      .expect(302);

    expect(response.headers.location).toContain("/login");
    expect(response.headers.location).toContain("google_error=");
  });

  it("redirects to login when the OAuth state is invalid", async () => {
    const app = createTestApp(() => "connected", {
      googleOAuthClient: createMockGoogleClient(),
    });

    const response = await request(app)
      .get("/api/auth/google/callback")
      .query({ code: "test-auth-code", state: "stale-or-forged-state" })
      .expect(302);

    expect(response.headers.location).toContain("/login");
    expect(response.headers.location).toContain("google_error=");
  });

  it("links an existing email/password user when Google returns the same verified email", async () => {
    const googleOAuthClient = createMockGoogleClient();
    const app = createTestApp(() => "connected", { googleOAuthClient });
    const agent = request.agent(app);

    await withOrigin(agent.post("/api/auth/register")).send({
      fullName: "Existing User",
      email: "google-user@example.com",
      password: "Str0ngPass!",
    });

    const start = await request(app)
      .get("/api/auth/google")
      .query({ returnTo: "/overview" })
      .expect(302);
    const state = new URL(String(start.headers.location)).searchParams.get("state");

    await agent
      .get("/api/auth/google/callback")
      .query({ code: "test-auth-code", state })
      .expect(302);

    const user = await User.findOne({ email: "google-user@example.com" });
    expect(user?.googleId).toBe("google-user-123");

    const me = await withOrigin(agent.get("/api/auth/me")).expect(200);
    expect(me.body.data.user.email).toBe("google-user@example.com");
  });

  it("does not create duplicate users on repeated Google sign-in", async () => {
    const googleOAuthClient = createMockGoogleClient();
    const app = createTestApp(() => "connected", { googleOAuthClient });
    const agent = request.agent(app);

    const start = await request(app).get("/api/auth/google").query({ returnTo: "/overview" }).expect(302);
    const state = new URL(String(start.headers.location)).searchParams.get("state");

    await agent.get("/api/auth/google/callback").query({ code: "first", state }).expect(302);

    const secondStart = await request(app).get("/api/auth/google").query({ returnTo: "/overview" }).expect(302);
    const secondState = new URL(String(secondStart.headers.location)).searchParams.get("state");
    await agent
      .get("/api/auth/google/callback")
      .query({ code: "second", state: secondState })
      .expect(302);

    const users = await User.find({ email: "google-user@example.com" });
    expect(users).toHaveLength(1);

    const sessions = await Session.find({ userId: users[0]?._id });
    expect(sessions.length).toBeGreaterThanOrEqual(2);
  });

  it("redirects to login when Google token exchange fails", async () => {
    const googleOAuthClient: GoogleOAuthClient = {
      buildAuthorizationUrl: ({ state }) =>
        `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
      exchangeAuthorizationCode: vi.fn().mockRejectedValue(new Error("token failed")),
      fetchUserInfo: vi.fn(),
    };
    const app = createTestApp(() => "connected", { googleOAuthClient });

    const start = await request(app).get("/api/auth/google").expect(302);
    const state = new URL(String(start.headers.location)).searchParams.get("state");

    const response = await request(app)
      .get("/api/auth/google/callback")
      .query({ code: "bad-code", state })
      .expect(302);

    expect(response.headers.location).toContain("/login");
    expect(response.headers.location).toContain("google_error=");
  });
});