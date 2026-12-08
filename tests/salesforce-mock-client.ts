import type { Env } from "../src/config/env.js";
import { AppError } from "../src/middleware/error-handler.js";
import {
  createSalesforceOAuthClient,
  type SalesforceOAuthClient,
} from "../src/modules/salesforce/salesforce-oauth.client.js";
import type { SalesforceEnvironment } from "../src/modules/salesforce/salesforce-oauth-state.model.js";

export type MockSalesforceState = {
  failTokenExchange?: boolean;
  failIdentity?: boolean;
  failOrganization?: boolean;
  failValidation?: boolean;
};

export function createMockSalesforceOAuthClient(
  env: Env,
  state: MockSalesforceState = {},
): SalesforceOAuthClient {
  const realClient = createSalesforceOAuthClient(env);

  return {
    buildAuthorizationUrl(input) {
      return realClient.buildAuthorizationUrl(input);
    },

    async exchangeAuthorizationCode({ code, oauthHost, codeVerifier }) {
      void oauthHost;
      void codeVerifier;
      if (state.failTokenExchange || code === "invalid-code") {
        throw new AppError("invalid_grant", 400);
      }
      return {
        access_token: "mock-access-token",
        refresh_token: "mock-refresh-token",
        instance_url: "https://example.my.salesforce.com",
        id: "https://login.salesforce.com/id/00Dxx/005xx",
        token_type: "Bearer",
        issued_at: `${Date.now()}`,
      };
    },

    async refreshAccessToken({ refreshToken, oauthHost }) {
      void oauthHost;
      if (refreshToken === "bad-refresh-token") {
        throw new AppError("invalid_grant", 400);
      }
      return {
        access_token: "mock-refreshed-access-token",
        refresh_token: "mock-refreshed-refresh-token",
        instance_url: "https://example.my.salesforce.com",
        id: "https://login.salesforce.com/id/00Dxx/005xx",
        token_type: "Bearer",
        issued_at: `${Date.now()}`,
      };
    },

    async fetchIdentity(identityUrl, accessToken) {
      void identityUrl;
      void accessToken;
      if (state.failIdentity) {
        throw new Error("identity failure");
      }
      return {
        organization_id: "00DMOCKORG000001",
        user_id: "005MOCKUSER00001",
        username: "mock.user@example.com",
        email: "mock.user@example.com",
        display_name: "Mock User",
      };
    },

    async fetchOrganizationName(instanceUrl, accessToken, apiVersion) {
      void instanceUrl;
      void accessToken;
      void apiVersion;
      if (state.failOrganization) {
        throw new Error("organization failure");
      }
      return "Mock Salesforce Org";
    },

    async validateConnection(instanceUrl, accessToken, apiVersion) {
      void instanceUrl;
      void accessToken;
      void apiVersion;
      if (state.failValidation) {
        throw new AppError("validation failure", 400);
      }
    },
  };
}

export function buildAuthorizeUrlForTest(
  environment: SalesforceEnvironment,
  state: string,
): string {
  const host =
    environment === "sandbox"
      ? "https://test.salesforce.com"
      : "https://login.salesforce.com";
  return `${host}/services/oauth2/authorize?state=${state}`;
}