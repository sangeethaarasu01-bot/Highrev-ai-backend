import type { SalesforceConnectionDocument } from "./salesforce-connection.model.js";
import type { PublicSalesforceConnection } from "./salesforce.types.js";

function resolveConnectedBy(
  connectedBy: SalesforceConnectionDocument["connectedBy"],
): { id: string; name?: string } {
  if (
    connectedBy &&
    typeof connectedBy === "object" &&
    "fullName" in connectedBy &&
    "_id" in connectedBy
  ) {
    const doc = connectedBy as { _id: { toString(): string }; fullName?: string };
    return { id: doc._id.toString(), name: doc.fullName?.trim() || undefined };
  }
  return { id: connectedBy.toString() };
}

export function toPublicSalesforceConnection(
  connection: SalesforceConnectionDocument,
): PublicSalesforceConnection {
  const connectedBy = resolveConnectedBy(connection.connectedBy);
  return {
    id: connection._id.toString(),
    workspaceId: connection.workspaceId.toString(),
    connectedBy: connectedBy.id,
    connectedByName: connectedBy.name,
    salesforceOrgId: connection.salesforceOrgId,
    salesforceUserId: connection.salesforceUserId,
    organizationName: connection.organizationName,
    connectionLabel: connection.connectionLabel,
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