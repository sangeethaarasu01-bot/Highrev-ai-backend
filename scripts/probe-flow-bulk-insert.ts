import dotenv from "dotenv";
import mongoose from "mongoose";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { createSalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../src/modules/salesforce/salesforce.service.js";
import { createToolingClientWithFieldDiscovery } from "../src/modules/salesforce/metadata/salesforce-clients-with-describe.js";
import { sanitizeFlowDefinitionRecord } from "../src/modules/salesforce/metadata/flow-extraction.logic.js";
import { SalesforceFlowMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { bulkInsertInBatches } from "../src/modules/salesforce/metadata/mongodb-bulk-insert.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);
  const conn = await SalesforceConnection.findOne({ connectionStatus: "active" });
  if (!conn) throw new Error("no_connection");
  const sf = createSalesforceService({
    env,
    oauthClient: createSalesforceOAuthClient(env),
    logger,
  });
  const { accessToken, instanceUrl } = await sf.ensureConnectionAccessToken(
    conn.workspaceId.toString(),
    conn.connectedBy.toString(),
    conn._id.toString(),
  );
  const tooling = await createToolingClientWithFieldDiscovery({
    instanceUrl,
    accessToken,
    apiVersion: env.SALESFORCE_API_VERSION,
  });
  const definitions = await tooling.queryAllFlowDefinitions();
  const snapshotId = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const docs = definitions.map((definition) => {
    const sanitized = sanitizeFlowDefinitionRecord(definition);
    return {
      workspaceId: conn.workspaceId,
      salesforceConnectionId: conn._id,
      extractionJobId: jobId,
      snapshotId,
      salesforceFlowDefinitionId: sanitized.salesforceFlowDefinitionId,
      apiName: sanitized.apiName,
      label: sanitized.label,
      description: definition.Description ?? undefined,
      processType: sanitized.processType,
      status: definition.IsActive ? "Active" : "Inactive",
      namespacePrefix: definition.NamespacePrefix ?? undefined,
      salesforceActiveVersionId: definition.ActiveVersionId ?? undefined,
      salesforceLatestVersionId: definition.LatestVersionId ?? undefined,
      lastModifiedDate: definition.LastModifiedDate
        ? new Date(definition.LastModifiedDate)
        : undefined,
      lastModifiedById: definition.LastModifiedById,
      triggerObject: definition.TriggerObjectOrEventLabel ?? undefined,
      triggerType: definition.TriggerType ?? undefined,
      triggerEvents: [],
      scheduledPaths: [],
      referencedObjects: [],
      referencedFields: [],
      invokedApexClasses: [],
      subflowReferences: [],
    };
  });
  const validationErrors: Array<{ key: string; message: string }> = [];
  for (const doc of docs) {
    const model = new SalesforceFlowMetadata(doc);
    const error = model.validateSync();
    if (error) {
      validationErrors.push({
        key: doc.salesforceFlowDefinitionId,
        message: error.message,
      });
    }
  }
  const bulk = await bulkInsertInBatches(SalesforceFlowMetadata, docs, 100);
  const persisted = await SalesforceFlowMetadata.countDocuments({ snapshotId });
  console.log(
    JSON.stringify(
      {
        definitions: definitions.length,
        validationErrorCount: validationErrors.length,
        validationSamples: validationErrors.slice(0, 5),
        bulk,
        persisted,
      },
      null,
      2,
    ),
  );
  await SalesforceFlowMetadata.deleteMany({ snapshotId });
  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});