import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { createSalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../src/modules/salesforce/salesforce.service.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { createSecurityExtractionProcessor } from "../src/modules/salesforce/metadata/security-extraction.processor.js";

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
    jobType: "security_metadata",
    status: "pending",
    maxRetries: 3,
  });
  const proc = createSecurityExtractionProcessor({
    env,
    logger,
    salesforceService: sf,
  });
  const started = Date.now();
  await proc.run(job._id.toString());
  const elapsedMs = Date.now() - started;
  const done = await MetadataExtractionJob.findById(job._id).lean();
  const snapshot = done?.snapshotId
    ? await SalesforceMetadataSnapshot.findById(done.snapshotId).lean()
    : null;
  console.log(
    JSON.stringify(
      {
        jobId: job._id.toString(),
        snapshotId: done?.snapshotId?.toString(),
        snapshotVersion: snapshot?.version,
        status: done?.status,
        snapshotStatus: snapshot?.status,
        profileCount: done?.profileCount,
        permissionSetCount: done?.permissionSetCount,
        grantedObjectPermissionCount: done?.grantedObjectPermissionCount,
        grantedFieldPermissionCount: done?.grantedFieldPermissionCount,
        componentAccessCount: done?.componentAccessCount,
        systemPermissionCount: done?.systemPermissionCount,
        failedComponentCount: done?.failedComponentCount,
        partialFailure: done?.partialFailure,
        errorMessage: done?.errorMessage,
        extractionCoverage: snapshot?.extractionCoverage,
        elapsedMs,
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