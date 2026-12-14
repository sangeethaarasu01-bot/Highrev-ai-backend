import { randomBytes } from "node:crypto";
import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { buildAuditRecord } from "../../database/audit/build-audit-record.js";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import { decryptField, encryptField } from "../../utils/field-encryption.js";
import {
  SalesforceConnection,
  type SalesforceConnectionDocument,
} from "./salesforce-connection.model.js";
import {
  SalesforceOAuthState,
  type SalesforceEnvironment,
} from "./salesforce-oauth-state.model.js";
import type { SalesforceOAuthClient } from "./salesforce-oauth.client.js";
import {
  assertSalesforceEnvironmentMatchesInstanceUrl,
  resolveSalesforceOAuthHost,
} from "./salesforce-oauth-host.js";
import { generateSalesforcePkcePair } from "./salesforce-pkce.js";
import { toPublicSalesforceConnection } from "./salesforce.mapper.js";
import type { PublicSalesforceConnection } from "./salesforce.types.js";
import { assertCanAddSalesforceConnection } from "./salesforce-connection-limit.js";
import { runInTransaction } from "../../database/transactions.js";

export type SalesforceServiceDeps = {
  env: Env;
  oauthClient: SalesforceOAuthClient;
  logger?: Logger;
};

export function createSalesforceService(deps: SalesforceServiceDeps) {
  const { env, oauthClient, logger } = deps;

  function encryptToken(value: string): string {
    return encryptField(value, env.SALESFORCE_TOKEN_ENCRYPTION_KEY);
  }

  function decryptToken(value: string): string {
    return decryptField(value, env.SALESFORCE_TOKEN_ENCRYPTION_KEY);
  }

  function resolveTokenExpiry(issuedAt?: string): Date | undefined {
    if (!issuedAt) {
      return undefined;
    }
    const issuedMs = Number(issuedAt);
    if (Number.isNaN(issuedMs)) {
      return undefined;
    }
    // Salesforce session timeout is org-specific; use configured estimate for refresh scheduling.
    return new Date(
      issuedMs + env.SALESFORCE_ACCESS_TOKEN_TTL_SECONDS * 1000,
    );
  }

  function audit(
    action: string,
    actorId: string,
    workspaceId: string,
    resourceId: string,
    metadata?: Record<string, unknown>,
  ): void {
    const record = buildAuditRecord({
      actorId,
      workspaceId,
      action,
      resourceType: "salesforce_connection",
      resourceId,
      metadata,
    });
    logger?.info({ audit: record }, "Salesforce audit event");
  }

  function assertSalesforceOAuthScopesConfigured(): void {
    const scopes = env.SALESFORCE_OAUTH_SCOPES.trim().split(/\s+/);
    if (scopes.includes("openid")) {
      throw new AppError(
        'SALESFORCE_OAUTH_SCOPES includes "openid". Unless your Connected App explicitly enables OpenID Connect, set SALESFORCE_OAUTH_SCOPES=api refresh_token in backend/.env and restart the API.',
        503,
      );
    }
  }

  function assertSalesforceOAuthCredentialsConfigured(): void {
    const id = env.SALESFORCE_CLIENT_ID.trim();
    const secret = env.SALESFORCE_CLIENT_SECRET.trim();
    const placeholderIds = new Set([
      "your-connected-app-consumer-key",
      "changeme",
      "replace-me",
    ]);
    if (
      placeholderIds.has(id) ||
      placeholderIds.has(secret) ||
      id.toLowerCase().includes("your-connected-app") ||
      secret.toLowerCase().includes("your-connected-app")
    ) {
      throw new AppError(
        "Salesforce OAuth is not configured. In backend/.env set SALESFORCE_CLIENT_ID and SALESFORCE_CLIENT_SECRET to the Consumer Key and Consumer Secret from your Salesforce Connected App (Setup → App Manager → your app → View Consumer Details).",
        503,
      );
    }
  }

  async function beginConnect(
    userId: string,
    workspaceId: string,
    environment: SalesforceEnvironment,
    metadata?: { connectionName?: string; instanceUrl?: string },
  ): Promise<{ authorizationUrl: string; state: string }> {
    assertSalesforceOAuthCredentialsConfigured();
    assertSalesforceOAuthScopesConfigured();
    await assertActiveWorkspaceMembership(userId, workspaceId);
    await assertCanAddSalesforceConnection(workspaceId, undefined, env);

    const instanceUrl = metadata?.instanceUrl?.trim();
    const connectionName = metadata?.connectionName?.trim();

    if (instanceUrl) {
      assertSalesforceEnvironmentMatchesInstanceUrl(environment, instanceUrl);
    }

    const oauthHost = resolveSalesforceOAuthHost(environment, instanceUrl);

    const state = randomBytes(32).toString("base64url");
    const { codeVerifier, codeChallenge } = generateSalesforcePkcePair();
    const expiresAt = new Date(
      Date.now() + env.SALESFORCE_OAUTH_STATE_TTL_SECONDS * 1000,
    );

    await SalesforceOAuthState.create({
      state,
      workspaceId,
      userId,
      environment,
      connectionName,
      instanceUrl,
      oauthHost,
      codeVerifier,
      expiresAt,
    });

    audit("salesforce.connect.initiated", userId, workspaceId, workspaceId, {
      environment,
      connectionName,
      instanceUrl,
      oauthHost,
    });

    return {
      state,
      authorizationUrl: oauthClient.buildAuthorizationUrl({
        oauthHost,
        state,
        codeChallenge,
      }),
    };
  }

  function assertInstanceUrlMatches(
    expected: string | undefined,
    actualInstanceUrl: string,
  ): void {
    if (!expected) {
      return;
    }
    const normalize = (value: string) => new URL(value.trim()).origin.toLowerCase();
    const expectedOrigin = normalize(expected);
    const actualOrigin = normalize(actualInstanceUrl);
    if (expectedOrigin !== actualOrigin) {
      throw new AppError(
        `Connected Salesforce org (${actualOrigin}) does not match the URL you entered (${expectedOrigin}). Check environment and My Domain URL.`,
        400,
      );
    }
  }

  async function completeOAuthCallback(input: {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
  }): Promise<{ connection: PublicSalesforceConnection; redirectUrl: string }> {
    if (input.error) {
      throw new AppError(
        input.errorDescription ?? "Salesforce authorization was denied",
        400,
      );
    }

    if (!input.code || !input.state) {
      throw new AppError("Invalid Salesforce OAuth callback parameters", 400);
    }

    const oauthState = await SalesforceOAuthState.findOne({
      state: input.state,
      consumedAt: { $exists: false },
    }).select("+codeVerifier");

    if (!oauthState || oauthState.expiresAt.getTime() < Date.now()) {
      throw new AppError("Invalid or expired OAuth state", 400);
    }

    if (!oauthState.codeVerifier) {
      throw new AppError("OAuth PKCE verifier is missing for this session", 400);
    }

    const tokenResponse = await oauthClient.exchangeAuthorizationCode({
      oauthHost: oauthState.oauthHost,
      code: input.code,
      codeVerifier: oauthState.codeVerifier,
    });

    assertInstanceUrlMatches(
      oauthState.instanceUrl,
      tokenResponse.instance_url,
    );

    const identity = await oauthClient.fetchIdentity(
      tokenResponse.id,
      tokenResponse.access_token,
    );

    const organizationName = await oauthClient.fetchOrganizationName(
      tokenResponse.instance_url,
      tokenResponse.access_token,
      env.SALESFORCE_API_VERSION,
    );

    const tokenExpiresAt = resolveTokenExpiry(tokenResponse.issued_at);
    const now = new Date();

    const workspaceId = oauthState.workspaceId;
    const salesforceOrgId = identity.organization_id;

    const connection = await runInTransaction(async (session) => {
      await assertCanAddSalesforceConnection(
        workspaceId.toString(),
        salesforceOrgId,
        env,
      );

      return SalesforceConnection.findOneAndUpdate(
        {
          workspaceId,
          salesforceOrgId,
        },
        {
          $set: {
            workspaceId,
            connectedBy: oauthState.userId,
            salesforceOrgId,
            salesforceUserId: identity.user_id,
            organizationName,
            connectionLabel: oauthState.connectionName || organizationName,
            username: identity.username,
            email: identity.email,
            instanceUrl: tokenResponse.instance_url,
            accessTokenEncrypted: encryptToken(tokenResponse.access_token),
            refreshTokenEncrypted: tokenResponse.refresh_token
              ? encryptToken(tokenResponse.refresh_token)
              : undefined,
            tokenExpiresAt,
            connectionStatus: "active",
            environment: oauthState.environment,
            lastConnectedAt: now,
            lastValidatedAt: now,
          },
          $unset: { statusMessage: "", disconnectedAt: "" },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
          session,
        },
      );
    });

    if (!connection) {
      throw new AppError("Failed to persist Salesforce connection", 500);
    }

    oauthState.consumedAt = now;
    await oauthState.save();

    const userId = oauthState.userId.toString();
    const workspaceIdStr = oauthState.workspaceId.toString();

    audit("salesforce.connect.completed", userId, workspaceIdStr, connection._id.toString(), {
      salesforceOrgId: identity.organization_id,
      environment: oauthState.environment,
    });

    const redirectUrl = new URL(env.SALESFORCE_OAUTH_SUCCESS_REDIRECT_URL);
    redirectUrl.searchParams.set("status", "success");
    redirectUrl.searchParams.set("connectionId", connection._id.toString());
    redirectUrl.searchParams.set("workspaceId", workspaceIdStr);

    return {
      connection: toPublicSalesforceConnection(connection),
      redirectUrl: redirectUrl.toString(),
    };
  }

  async function getConnectionWithSecrets(
    workspaceId: string,
    userId: string,
    connectionId: string,
  ): Promise<SalesforceConnectionDocument> {
    await assertActiveWorkspaceMembership(userId, workspaceId);

    const connection = await SalesforceConnection.findOne({
      _id: connectionId,
      workspaceId,
      connectionStatus: { $ne: "revoked" },
    }).select("+accessTokenEncrypted +refreshTokenEncrypted");

    if (!connection) {
      throw new AppError("Salesforce connection not found", 404);
    }

    return connection;
  }

  async function listConnections(
    userId: string,
    workspaceId: string,
  ): Promise<PublicSalesforceConnection[]> {
    await assertActiveWorkspaceMembership(userId, workspaceId);

    const connections = await SalesforceConnection.find({
      workspaceId,
      connectionStatus: { $ne: "revoked" },
    })
      .populate("connectedBy", "fullName")
      .sort({ createdAt: -1 });

    return connections.map(toPublicSalesforceConnection);
  }

  async function getConnection(
    userId: string,
    workspaceId: string,
    connectionId: string,
  ): Promise<PublicSalesforceConnection> {
    const connection = await getConnectionWithSecrets(
      workspaceId,
      userId,
      connectionId,
    );
    return toPublicSalesforceConnection(connection);
  }

  async function refreshConnection(
    userId: string,
    workspaceId: string,
    connectionId: string,
  ): Promise<PublicSalesforceConnection> {
    const connection = await getConnectionWithSecrets(
      workspaceId,
      userId,
      connectionId,
    );

    if (!connection.refreshTokenEncrypted) {
      throw new AppError("Refresh token is not available for this connection", 400);
    }

    const refreshToken = decryptToken(connection.refreshTokenEncrypted);

    try {
      const oauthHost = resolveSalesforceOAuthHost(
        connection.environment,
        connection.instanceUrl,
      );
      const tokenResponse = await oauthClient.refreshAccessToken({
        oauthHost,
        refreshToken,
      });

      connection.accessTokenEncrypted = encryptToken(tokenResponse.access_token);
      if (tokenResponse.refresh_token) {
        connection.refreshTokenEncrypted = encryptToken(tokenResponse.refresh_token);
      }
      connection.tokenExpiresAt = resolveTokenExpiry(tokenResponse.issued_at);
      connection.connectionStatus = "active";
      connection.lastConnectedAt = new Date();
      connection.statusMessage = undefined;
      await connection.save();

      audit("salesforce.token.refreshed", userId, workspaceId, connectionId);

      return toPublicSalesforceConnection(connection);
    } catch (error) {
      connection.connectionStatus = "expired";
      connection.statusMessage =
        error instanceof AppError ? error.message : "Token refresh failed";
      await connection.save();
      throw error;
    }
  }

  async function validateConnection(
    userId: string,
    workspaceId: string,
    connectionId: string,
  ): Promise<PublicSalesforceConnection> {
    const connection = await getConnectionWithSecrets(
      workspaceId,
      userId,
      connectionId,
    );

    const accessToken = decryptToken(connection.accessTokenEncrypted);

    try {
      await oauthClient.validateConnection(
        connection.instanceUrl,
        accessToken,
        env.SALESFORCE_API_VERSION,
      );
      connection.connectionStatus = "active";
      connection.lastValidatedAt = new Date();
      connection.statusMessage = undefined;
      await connection.save();

      audit("salesforce.connection.validated", userId, workspaceId, connectionId);

      return toPublicSalesforceConnection(connection);
    } catch (error) {
      connection.connectionStatus = "error";
      connection.statusMessage =
        error instanceof AppError ? error.message : "Validation failed";
      connection.lastValidatedAt = new Date();
      await connection.save();
      throw error;
    }
  }

  async function refreshConnectionInternal(
    workspaceId: string,
    connectionId: string,
  ): Promise<void> {
    const connection = await SalesforceConnection.findOne({
      _id: connectionId,
      workspaceId,
      connectionStatus: { $ne: "revoked" },
    }).select("+accessTokenEncrypted +refreshTokenEncrypted");

    if (!connection || !connection.refreshTokenEncrypted) {
      throw new AppError("Salesforce refresh token is unavailable", 400);
    }

    const refreshToken = decryptToken(connection.refreshTokenEncrypted);
    const oauthHost = resolveSalesforceOAuthHost(
      connection.environment,
      connection.instanceUrl,
    );
    const tokenResponse = await oauthClient.refreshAccessToken({
      oauthHost,
      refreshToken,
    });

    connection.accessTokenEncrypted = encryptToken(tokenResponse.access_token);
    if (tokenResponse.refresh_token) {
      connection.refreshTokenEncrypted = encryptToken(tokenResponse.refresh_token);
    }
    connection.tokenExpiresAt = resolveTokenExpiry(tokenResponse.issued_at);
    connection.connectionStatus = "active";
    connection.lastConnectedAt = new Date();
    connection.statusMessage = undefined;
    await connection.save();
  }

  async function ensureConnectionAccessToken(
    workspaceId: string,
    userId: string,
    connectionId: string,
  ): Promise<{ accessToken: string; instanceUrl: string }> {
    const connection = await getConnectionWithSecrets(
      workspaceId,
      userId,
      connectionId,
    );

    const isExpired =
      connection.connectionStatus === "expired" ||
      (connection.tokenExpiresAt !== undefined &&
        connection.tokenExpiresAt.getTime() <= Date.now());

    if (isExpired) {
      await refreshConnection(userId, workspaceId, connectionId);
      const refreshed = await getConnectionWithSecrets(
        workspaceId,
        userId,
        connectionId,
      );
      return {
        accessToken: decryptToken(refreshed.accessTokenEncrypted),
        instanceUrl: refreshed.instanceUrl,
      };
    }

    return {
      accessToken: decryptToken(connection.accessTokenEncrypted),
      instanceUrl: connection.instanceUrl,
    };
  }

  async function disconnectConnection(
    userId: string,
    workspaceId: string,
    connectionId: string,
  ): Promise<void> {
    await assertActiveWorkspaceMembership(userId, workspaceId);

    const connection = await SalesforceConnection.findOne({
      _id: connectionId,
      workspaceId,
    });

    if (!connection || connection.connectionStatus === "revoked") {
      throw new AppError("Salesforce connection not found", 404);
    }

    connection.connectionStatus = "revoked";
    connection.disconnectedAt = new Date();
    connection.statusMessage = "Disconnected by user";
    connection.accessTokenEncrypted = encryptToken("revoked");
    connection.refreshTokenEncrypted = undefined;
    await connection.save();

    audit("salesforce.connection.disconnected", userId, workspaceId, connectionId);
  }

  return {
    beginConnect,
    completeOAuthCallback,
    listConnections,
    getConnection,
    refreshConnection,
    validateConnection,
    disconnectConnection,
    ensureConnectionAccessToken,
    refreshConnectionInternal,
    decryptToken,
    encryptToken,
  };
}