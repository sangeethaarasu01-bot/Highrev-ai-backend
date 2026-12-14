import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { createSalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../src/modules/salesforce/salesforce.service.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { createFlowExtractionProcessor } from "../src/modules/salesforce/metadata/flow-extraction.processor.js";
import { createMongoSourceCodeStorage } from "../src/modules/salesforce/metadata/storage/source-code-storage.js";
import { SalesforceFlowVersionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);
  const conn = await SalesforceConnection.findOne({ connectionStatus: "active" });
  if (!conn) {
    throw new Error("no_connection");
  }
  const sf = createSalesforceService({
    env,
    oauthClient: createSalesforceOAuthClient(env),
    logger,
  });
  const job = await MetadataExtractionJob.create({
    workspaceId: conn.workspaceId,
    salesforceConnectionId: conn._id,
    createdBy: conn.connectedBy,
    jobType: "flow_metadata",
    status: "pending",
    maxRetries: 3,
  });
  const proc = createFlowExtractionProcessor({
    env,
    logger,
    salesforceService: sf,
    sourceCodeStorage: createMongoSourceCodeStorage(),
  });
  await proc.run(job._id.toString());
  const done = await MetadataExtractionJob.findById(job._id).lean();
  const versionsInDb = done?.snapshotId
    ? await SalesforceFlowVersionMetadata.countDocuments({ snapshotId: done.snapshotId })
    : 0;
  console.log(
    JSON.stringify(
      {
        jobId: job._id.toString(),
        snapshotId: done?.snapshotId?.toString(),
        status: done?.status,
        flowCount: done?.flowCount,
        flowVersionCount: done?.flowVersionCount,
        flowElementCount: done?.flowElementCount,
        partialFailure: done?.partialFailure,
        errorMessage: done?.errorMessage,
        versionsInDb,
      },
      null,
      2,
    ),
  );
  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});