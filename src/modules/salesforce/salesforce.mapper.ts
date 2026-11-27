import type { SalesforceConnectionDocument } from "./salesforce-connection.model.js";
import type { PublicSalesforceConnection } from "./salesforce.types.js";

export function toPublicSalesforceConnection(
  connection: SalesforceConnectionDocument,
): PublicSalesforceConnection {
  return {
    id: connection._id.toString(),
    workspaceId: connection.workspaceId.toString(),
    connectedBy: connection.connectedBy.toString(),
    salesforceOrgId: connection.salesforceOrgId,
    salesforceUserId: connection.salesforceUserId,
    organizationName: connection.organizationName,
    username: connection.username,
    email: connection.email,
    instanceUrl: connection.instanceUrl,
    connectionStatus: connection.connectionStatus,
    environment: connection.environment,
    tokenExpiresAt: connection.tokenExpiresAt?.toISOString(),
    lastConnectedAt: connection.lastConnectedAt.toISOString(),
    lastValidatedAt: connection.lastValidatedAt?.toISOString(),
    statusMessage: connection.statusMessage,
    createdAt: connection.createdAt.toISOString(),
    updatedAt: connection.updatedAt.toISOString(),
  };
}