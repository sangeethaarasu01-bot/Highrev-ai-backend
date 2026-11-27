import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import type { SalesforceEnvironment } from "./salesforce-oauth-state.model.js";
import type {
  SalesforceIdentityResponse,
  SalesforceOrganizationQueryResult,
  SalesforceTokenResponse,
} from "./salesforce.types.js";

export type SalesforceOAuthClient = {
  buildAuthorizationUrl(input: {
    environment: SalesforceEnvironment;
    state: string;
  }): string;
  exchangeAuthorizationCode(input: {
    environment: SalesforceEnvironment;
    code: string;
  }): Promise<SalesforceTokenResponse>;
  refreshAccessToken(input: {
    environment: SalesforceEnvironment;
    refreshToken: string;
  }): Promise<SalesforceTokenResponse>;
  fetchIdentity(identityUrl: string, accessToken: string): Promise<SalesforceIdentityResponse>;
  fetchOrganizationName(
    instanceUrl: string,
    accessToken: string,
    apiVersion: string,
  ): Promise<string>;
  validateConnection(
    instanceUrl: string,
    accessToken: string,
    apiVersion: string,
  ): Promise<void>;
};

function loginHost(environment: SalesforceEnvironment): string {
  return environment === "sandbox"
    ? "https://test.salesforce.com"
    : "https://login.salesforce.com";
}

export function createSalesforceOAuthClient(env: Env): SalesforceOAuthClient {
  return {
    buildAuthorizationUrl({ environment, state }) {
      const host = loginHost(environment);
      const params = new URLSearchParams({
        response_type: "code",
        client_id: env.SALESFORCE_CLIENT_ID,
        redirect_uri: env.SALESFORCE_OAUTH_CALLBACK_URL,
        scope: env.SALESFORCE_OAUTH_SCOPES,
        state,
      });
      return `${host}/services/oauth2/authorize?${params.toString()}`;
    },

    async exchangeAuthorizationCode({ environment, code }) {
      return postTokenRequest(environment, {
        grant_type: "authorization_code",
        code,
        client_id: env.SALESFORCE_CLIENT_ID,
        client_secret: env.SALESFORCE_CLIENT_SECRET,
        redirect_uri: env.SALESFORCE_OAUTH_CALLBACK_URL,
      });
    },

    async refreshAccessToken({ environment, refreshToken }) {
      return postTokenRequest(environment, {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: env.SALESFORCE_CLIENT_ID,
        client_secret: env.SALESFORCE_CLIENT_SECRET,
      });
    },

    async fetchIdentity(identityUrl, accessToken) {
      const response = await fetch(identityUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return parseJsonResponse<SalesforceIdentityResponse>(
        response,
        "retrieve Salesforce identity",
      );
    },

    async fetchOrganizationName(instanceUrl, accessToken, apiVersion) {
      const query = encodeURIComponent("SELECT Name FROM Organization LIMIT 1");
      const response = await fetch(
        `${instanceUrl}/services/data/v${apiVersion}/query?q=${query}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      const payload = await parseJsonResponse<SalesforceOrganizationQueryResult>(
        response,
        "retrieve Salesforce organization",
      );
      const name = payload.records[0]?.Name;
      if (!name) {
        throw new AppError("Salesforce organization name could not be determined", 502);
      }
      return name;
    },

    async validateConnection(instanceUrl, accessToken, apiVersion) {
      const response = await fetch(
        `${instanceUrl}/services/data/v${apiVersion}/limits`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) {
        throw new AppError("Salesforce connection validation failed", 400);
      }
    },
  };
}

async function postTokenRequest(
  environment: SalesforceEnvironment,
  body: Record<string, string>,
): Promise<SalesforceTokenResponse> {
  const host = loginHost(environment);
  const response = await fetch(`${host}/services/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });

  const payload = (await response.json().catch(() => ({}))) as
    | SalesforceTokenResponse
    | { error?: string; error_description?: string };

  if (!response.ok) {
    const message =
      "error_description" in payload && payload.error_description
        ? payload.error_description
        : "error" in payload && payload.error
          ? payload.error
          : "Salesforce token exchange failed";
    throw new AppError(message, 400);
  }

  return payload as SalesforceTokenResponse;
}

async function parseJsonResponse<T>(
  response: Response,
  action: string,
): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T;
  if (!response.ok) {
    throw new AppError(`Failed to ${action}`, 502);
  }
  return payload;
}