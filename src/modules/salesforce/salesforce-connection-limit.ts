import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { SalesforceConnection } from "./salesforce-connection.model.js";

export function readSalesforceConnectionLimit(env: Env): number {
  return env.SALESFORCE_CONNECTION_LIMIT;
}

export async function countActiveSalesforceConnections(
  workspaceId: string,
): Promise<number> {
  return SalesforceConnection.countDocuments({
    workspaceId,
    connectionStatus: "active",
  });
}

export async function assertCanAddSalesforceConnection(
  workspaceId: string,
  salesforceOrgId: string | undefined,
  env: Env,
): Promise<void> {
  const limit = readSalesforceConnectionLimit(env);
  if (salesforceOrgId) {
    const existing = await SalesforceConnection.findOne({
      workspaceId,
      salesforceOrgId,
      connectionStatus: { $ne: "revoked" },
    }).select("_id");
    if (existing) {
      return;
    }
  }

  const activeCount = await countActiveSalesforceConnections(workspaceId);
  if (activeCount >= limit) {
    throw new AppError(
      `Salesforce connection limit reached (${limit}). Disconnect an organization before connecting another.`,
      409,
    );
  }
}