/**
 * Phase 6 verification helper (no secrets in output).
 */
import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceFlowMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceFlowVersionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);

  const connection = await SalesforceConnection.findOne({ connectionStatus: "active" }).lean();
  const flowSnapshot = await SalesforceMetadataSnapshot.findOne({
    salesforceConnectionId: connection?._id,
    snapshotKind: "flow_metadata",
    flowCount: 117,
  })
    .sort({ version: -1 })
    .lean();

  const snapshotId =
    flowSnapshot?._id ??
    (
      await SalesforceMetadataSnapshot.findOne({
        salesforceConnectionId: connection?._id,
        snapshotKind: "flow_metadata",
      })
        .sort({ version: -1 })
        .lean()
    )?._id;

  let flowUi: Record<string, unknown> = { error: "no_snapshot" };
  if (snapshotId) {
    const total = await SalesforceFlowMetadata.countDocuments({ snapshotId });
    const withNamespace = await SalesforceFlowMetadata.countDocuments({
      snapshotId,
      namespacePrefix: { $exists: true, $ne: null },
    });
    const managedSample = await SalesforceFlowMetadata.find({
      snapshotId,
      namespacePrefix: { $exists: true, $ne: null },
    })
      .sort({ apiName: 1 })
      .limit(5)
      .select("apiName label namespacePrefix salesforceFlowDefinitionId activeVersionNumber latestVersionNumber")
      .lean();
    const versionCount = await SalesforceFlowVersionMetadata.countDocuments({ snapshotId });
    const flowsWithVersionNumbers = await SalesforceFlowMetadata.countDocuments({
      snapshotId,
      $or: [
        { activeVersionNumber: { $exists: true, $ne: null } },
        { latestVersionNumber: { $exists: true, $ne: null } },
      ],
    });
    const pageSize = 25;
    const totalPages = Math.ceil(total / pageSize);
    flowUi = {
      snapshotId: snapshotId.toString(),
      snapshotVersion: flowSnapshot?.version,
      snapshotStatus: flowSnapshot?.status,
      apiListTotal: total,
      explorerPageSize: pageSize,
      explorerTotalPages: totalPages,
      managedPackageFlowCount: withNamespace,
      managedSample,
      flowVersionRowsInDb: versionCount,
      flowsWithActiveOrLatestVersionNumber: flowsWithVersionNumbers,
    };
  }

  console.log(
    JSON.stringify(
      {
        aiProvider: env.AI_PROVIDER,
        anthropicConfigured: Boolean(env.ANTHROPIC_API_KEY?.trim()),
        openrouterConfigured: Boolean(env.OPENROUTER_API_KEY?.trim()),
        anthropicModel: env.ANTHROPIC_MODEL,
        flowExplorerBackend: flowUi,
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