import type { SalesforceConnectionStatus } from "./salesforce-connection.model.js";
import type { SalesforceEnvironment } from "./salesforce-oauth-state.model.js";

export type SalesforceTokenResponse = {
  access_token: string;
  refresh_token?: string;
  instance_url: string;
  id: string;
  token_type: string;
  issued_at?: string;
  signature?: string;
};

export type SalesforceIdentityResponse = {
  organization_id: string;
  user_id: string;
  username: string;
  email?: string;
  display_name?: string;
  nick_name?: string;
};

export type SalesforceOrganizationQueryResult = {
  records: Array<{ Name: string }>;
};

export type PublicSalesforceConnection = {
  id: string;
  workspaceId: string;
  connectedBy: string;
  connectedByName?: string;
  salesforceOrgId: string;
  salesforceUserId: string;
  organizationName: string;
  connectionLabel?: string;
  username: string;
  email?: string;
  instanceUrl: string;
  connectionStatus: SalesforceConnectionStatus;
  environment: SalesforceEnvironment;
  tokenExpiresAt?: string;
  lastConnectedAt: string;
  lastValidatedAt?: string;
  statusMessage?: string;
  createdAt: string;
  updatedAt: string;
};