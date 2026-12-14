import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { parseEnv, resetEnvCache } from "../src/config/env.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceOAuthState } from "../src/modules/salesforce/salesforce-oauth-state.model.js";
import { decryptField, encryptField } from "../src/utils/field-encryption.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";
import { createMockSalesforceOAuthClient } from "./salesforce-mock-client.js";

describe("Salesforce organization connection", () => {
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
    const response = await withOrigin(agent.post("/api/workspaces")).send({ name });
    expect(response.status).toBe(201);
    return response.body.data.workspace.id as string;
  }

  function createSalesforceApp(mockState?: Parameters<typeof createMockSalesforceOAuthClient>[1]) {
    resetEnvCache();
    const env = parseEnv(process.env);
    const salesforceOAuthClient = createMockSalesforceOAuthClient(env, mockState);
    return createTestApp(() => "connected", { salesforceOAuthClient });
  }

  it("rejects connect when Salesforce client credentials are still placeholders", async () => {
    resetEnvCache();
    const previousId = process.env.SALESFORCE_CLIENT_ID;
    const previousSecret = process.env.SALESFORCE_CLIENT_SECRET;
    process.env.SALESFORCE_CLIENT_ID = "your-connected-app-consumer-key";
    process.env.SALESFORCE_CLIENT_SECRET = "your-connected-app-consumer-secret";

    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "placeholder-creds");
    const workspaceId = await createWorkspace(agent, "Placeholder Creds");

    try {
      const response = await agent
        .get("/api/salesforce/connect")
        .query({ workspaceId, environment: "sandbox" });

      expect(response.status).toBe(503);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain("Salesforce OAuth is not configured");
    } finally {
      process.env.SALESFORCE_CLIENT_ID = previousId;
      process.env.SALESFORCE_CLIENT_SECRET = previousSecret;
      resetEnvCache();
    }
  });

  it("generates a Salesforce authorization URL", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "url");
    const workspaceId = await createWorkspace(agent, "SF Workspace");

    const response = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId, environment: "sandbox" });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.authorizationUrl).toContain("test.salesforce.com");
    expect(response.body.data.authorizationUrl).toContain("client_id=");
    expect(response.body.data.authorizationUrl).toContain("code_challenge=");
    expect(response.body.data.authorizationUrl).toContain(
      "code_challenge_method=S256",
    );
    expect(response.body.data.state).toBeTruthy();
    expect(JSON.stringify(response.body)).not.toContain("mock-access-token");
  });

  it("rejects invalid OAuth callback state", async () => {
    const app = createSalesforceApp();
    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "valid-code",
        state: "invalid-state",
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=error");
  });

  it("handles failed token exchange during callback", async () => {
    const app = createSalesforceApp({ failTokenExchange: true });
    const agent = request.agent(app);
    await registerAndLogin(agent, "fail");
    const workspaceId = await createWorkspace(agent, "Fail Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "good-code",
        state: initiate.body.data.state,
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=error");
  });

  it("generates authorization URL using custom instance URL from POST connect", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "post-connect");
    const workspaceId = await createWorkspace(agent, "POST Connect");

    const instanceUrl = "https://acme-dev.sandbox.my.salesforce.com";
    const response = await withOrigin(agent.post("/api/salesforce/connect")).send({
      workspaceId,
      environment: "sandbox",
      connectionName: "Acme Dev",
      instanceUrl,
    });

    expect(response.status).toBe(200);
    expect(response.body.data.authorizationUrl).toContain("test.salesforce.com");
    expect(response.body.data.authorizationUrl).toContain("services/oauth2/authorize");

    const orgfarmUrl =
      "https://orgfarm-test-dev-ed.develop.my.salesforce.com";
    const orgfarmResponse = await withOrigin(
      agent.post("/api/salesforce/connect"),
    ).send({
      workspaceId,
      environment: "production",
      connectionName: "OrgFarm",
      instanceUrl: orgfarmUrl,
    });
    expect(orgfarmResponse.status).toBe(200);
    expect(orgfarmResponse.body.data.authorizationUrl).toContain(
      "orgfarm-test-dev-ed.develop.my.salesforce.com",
    );

    const oauthState = await SalesforceOAuthState.findOne({
      state: response.body.data.state,
    }).lean();
    expect(oauthState?.connectionName).toBe("Acme Dev");
    expect(oauthState?.instanceUrl).toBe(instanceUrl);
  });

  it("completes OAuth callback and stores encrypted credentials", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "callback");
    const workspaceId = await createWorkspace(agent, "Callback Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId, environment: "production" });

    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "good-code",
        state: initiate.body.data.state,
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=success");
    expect(response.headers.location).toContain("connectionId=");

    const stored = await SalesforceConnection.findOne({ workspaceId }).select(
      "+accessTokenEncrypted +refreshTokenEncrypted",
    );
    expect(stored).toBeTruthy();
    expect(stored?.accessTokenEncrypted).not.toBe("mock-access-token");
    expect(stored?.accessTokenEncrypted).toContain("v1:");
    expect(stored?.organizationName).toBe("Mock Salesforce Org");

    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    expect(decryptField(stored!.accessTokenEncrypted, key)).toBe("mock-access-token");
    expect(stored?.refreshTokenEncrypted).toBeTruthy();
    expect(decryptField(stored!.refreshTokenEncrypted!, key)).toBe(
      "mock-refresh-token",
    );
  });

  it("encrypts and decrypts token material", () => {
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
    const encrypted = encryptField("secret-token", key);
    expect(encrypted).toContain("v1:");
    expect(decryptField(encrypted, key)).toBe("secret-token");
  });

  it("refreshes Salesforce tokens", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "refresh");
    const workspaceId = await createWorkspace(agent, "Refresh Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const connection = await SalesforceConnection.findOne({ workspaceId });
    const refreshResponse = await withOrigin(
      agent.post(`/api/salesforce/connections/${connection?._id}/refresh`),
    ).query({ workspaceId });

    expect(refreshResponse.status).toBe(200);
    expect(refreshResponse.body.data.connection.connectionStatus).toBe("active");
    expect(JSON.stringify(refreshResponse.body)).not.toContain(
      "mock-refreshed-access-token",
    );
  });

  it("validates Salesforce connections", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "validate");
    const workspaceId = await createWorkspace(agent, "Validate Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const connection = await SalesforceConnection.findOne({ workspaceId });
    const validateResponse = await withOrigin(
      agent.post(`/api/salesforce/connections/${connection?._id}/validate`),
    ).query({ workspaceId });

    expect(validateResponse.status).toBe(200);
    expect(validateResponse.body.data.connection.lastValidatedAt).toBeTruthy();
  });

  it("marks validation failures without exposing tokens", async () => {
    const app = createSalesforceApp({ failValidation: true });
    const agent = request.agent(app);
    await registerAndLogin(agent, "invalid");
    const workspaceId = await createWorkspace(agent, "Invalid Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const connection = await SalesforceConnection.findOne({ workspaceId });
    const validateResponse = await withOrigin(
      agent.post(`/api/salesforce/connections/${connection?._id}/validate`),
    ).query({ workspaceId });

    expect(validateResponse.status).toBe(400);
    expect(JSON.stringify(validateResponse.body)).not.toContain("mock-access-token");
  });

  it("requires authentication", async () => {
    const app = createSalesforceApp();
    const response = await request(app)
      .get("/api/salesforce/connect")
      .query({ workspaceId: "000000000000000000000000" });

    expect(response.status).toBe(401);
  });

  it("prevents cross-workspace access", async () => {
    const app = createSalesforceApp();
    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await registerAndLogin(agentA, "cross-a");
    await registerAndLogin(agentB, "cross-b");
    const workspaceA = await createWorkspace(agentA, "Workspace A");

    const response = await agentB
      .get("/api/salesforce/connect")
      .query({ workspaceId: workspaceA, environment: "production" });

    expect(response.status).toBe(403);
  });

  it("disconnects Salesforce connections for admins", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "disconnect");
    const workspaceId = await createWorkspace(agent, "Disconnect Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const connection = await SalesforceConnection.findOne({ workspaceId });
    const disconnectResponse = await withOrigin(
      agent.delete(`/api/salesforce/connections/${connection?._id}`),
    ).query({ workspaceId });

    expect(disconnectResponse.status).toBe(200);
    const updated = await SalesforceConnection.findById(connection?._id);
    expect(updated?.connectionStatus).toBe("revoked");
  });

  it("consumes OAuth state only once", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "once");
    const workspaceId = await createWorkspace(agent, "Once Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const replay = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "good-code",
        state: initiate.body.data.state,
      })
      .redirects(0);
    expect(replay.status).toBe(302);
    expect(replay.headers.location).toContain("status=error");

    const consumed = await SalesforceOAuthState.findOne({
      state: initiate.body.data.state,
    });
    expect(consumed?.consumedAt).toBeTruthy();
  });

  it("handles OAuth provider error redirects", async () => {
    const app = createSalesforceApp();
    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        error: "access_denied",
        error_description: "User denied access",
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=error");
    expect(response.headers.location).toContain("User+denied+access");
  });

  it("uses production login host for production connections", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "production-host");
    const workspaceId = await createWorkspace(agent, "Production Host");

    const response = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId, environment: "production" });

    expect(response.status).toBe(200);
    expect(response.body.data.authorizationUrl).toContain("login.salesforce.com");
  });

  it("rejects expired OAuth state on callback", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "expired-state");
    const workspaceId = await createWorkspace(agent, "Expired State");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    const stateValue = initiate.body.data.state as string;
    await SalesforceOAuthState.updateOne(
      { state: stateValue },
      { expiresAt: new Date(Date.now() - 60_000) },
    );

    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "good-code",
        state: stateValue,
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=error");
  });

  it("rejects invalid authorization codes", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "bad-code");
    const workspaceId = await createWorkspace(agent, "Bad Code");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "invalid-code",
        state: initiate.body.data.state,
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=error");
  });

  it("fails callback when Salesforce identity cannot be retrieved", async () => {
    const app = createSalesforceApp({ failIdentity: true });
    const agent = request.agent(app);
    await registerAndLogin(agent, "identity-fail");
    const workspaceId = await createWorkspace(agent, "Identity Fail");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    const response = await request(app)
      .get("/api/salesforce/callback")
      .query({
        code: "good-code",
        state: initiate.body.data.state,
      })
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("status=error");
    const stored = await SalesforceConnection.find({ workspaceId });
    expect(stored).toHaveLength(0);
  });

  it("reconnects an existing Salesforce org without creating duplicates", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "reconnect");
    const workspaceId = await createWorkspace(agent, "Reconnect");

    const first = await agent.get("/api/salesforce/connect").query({ workspaceId });
    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: first.body.data.state,
    });

    const initial = await SalesforceConnection.find({ workspaceId });
    expect(initial).toHaveLength(1);
    const firstConnectionId = initial[0]!._id.toString();

    const second = await agent.get("/api/salesforce/connect").query({ workspaceId });
    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: second.body.data.state,
    });

    const afterReconnect = await SalesforceConnection.find({ workspaceId });
    expect(afterReconnect).toHaveLength(1);
    expect(afterReconnect[0]!._id.toString()).toBe(firstConnectionId);
    expect(afterReconnect[0]!.connectionStatus).toBe("active");
  });

  it("marks connection expired when refresh token is invalid", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "refresh-fail");
    const workspaceId = await createWorkspace(agent, "Refresh Fail");
    const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const connection = await SalesforceConnection.findOne({ workspaceId }).select(
      "+refreshTokenEncrypted",
    );
    connection!.refreshTokenEncrypted = encryptField("bad-refresh-token", key);
    await connection!.save();

    const refreshResponse = await withOrigin(
      agent.post(`/api/salesforce/connections/${connection?._id}/refresh`),
    ).query({ workspaceId });

    expect(refreshResponse.status).toBe(400);
    const updated = await SalesforceConnection.findById(connection?._id);
    expect(updated?.connectionStatus).toBe("expired");
    expect(JSON.stringify(refreshResponse.body)).not.toContain("mock-refreshed-access-token");
  });

  it("prevents cross-workspace connection listing", async () => {
    const app = createSalesforceApp();
    const owner = request.agent(app);
    const outsider = request.agent(app);
    await registerAndLogin(owner, "list-owner");
    await registerAndLogin(outsider, "list-outsider");
    const workspaceId = await createWorkspace(owner, "List Workspace");

    const initiate = await owner
      .get("/api/salesforce/connect")
      .query({ workspaceId });
    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const response = await outsider
      .get("/api/salesforce/connections")
      .query({ workspaceId });

    expect(response.status).toBe(403);
  });

  it("allows members to refresh but only admins to disconnect", async () => {
    const app = createSalesforceApp();
    const owner = request.agent(app);
    const member = request.agent(app);
    await registerAndLogin(owner, "role-owner");
    await registerAndLogin(member, "role-member");
    const workspaceId = await createWorkspace(owner, "Role Workspace");

    const { WorkspaceMembership } = await import(
      "../src/modules/memberships/membership.model.js"
    );
    const memberMe = await member.get("/api/auth/me");
    await WorkspaceMembership.create({
      workspaceId,
      userId: memberMe.body.data.user.id,
      role: "member",
      status: "active",
      joinedAt: new Date(),
    });

    const initiate = await owner
      .get("/api/salesforce/connect")
      .query({ workspaceId });
    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const connection = await SalesforceConnection.findOne({ workspaceId });

    const refresh = await withOrigin(
      member.post(`/api/salesforce/connections/${connection?._id}/refresh`),
    ).query({ workspaceId });
    expect(refresh.status).toBe(200);

    const disconnect = await withOrigin(
      member.delete(`/api/salesforce/connections/${connection?._id}`),
    ).query({ workspaceId });
    expect(disconnect.status).toBe(403);
  });

  it("lists connections without token fields", async () => {
    const app = createSalesforceApp();
    const agent = request.agent(app);
    await registerAndLogin(agent, "list");
    const workspaceId = await createWorkspace(agent, "List Workspace");

    const initiate = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId });

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: initiate.body.data.state,
    });

    const listResponse = await agent
      .get("/api/salesforce/connections")
      .query({ workspaceId });

    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data.connections).toHaveLength(1);
    expect(JSON.stringify(listResponse.body)).not.toContain("accessTokenEncrypted");
    expect(JSON.stringify(listResponse.body)).not.toContain("mock-access-token");
  });

  it("enforces server-side connection limits", async () => {
    resetEnvCache();
    const env = parseEnv({
      ...process.env,
      SALESFORCE_CONNECTION_LIMIT: "1",
    });
    const app = createTestApp(() => "connected", {
      envOverrides: { SALESFORCE_CONNECTION_LIMIT: "1" },
      salesforceOAuthClient: createMockSalesforceOAuthClient(env),
    });
    const agent = request.agent(app);
    await registerAndLogin(agent, "limit");
    const workspaceId = await createWorkspace(agent, "Limit Workspace");

    const first = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId, environment: "sandbox" });
    expect(first.status).toBe(200);

    await request(app).get("/api/salesforce/callback").query({
      code: "good-code",
      state: first.body.data.state,
    });

    const activeConnections = await SalesforceConnection.countDocuments({
      workspaceId,
      connectionStatus: "active",
    });
    expect(activeConnections).toBe(1);

    const blocked = await agent
      .get("/api/salesforce/connect")
      .query({ workspaceId, environment: "production" });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain("connection limit");
  });
});