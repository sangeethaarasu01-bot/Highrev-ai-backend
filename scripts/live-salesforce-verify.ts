/**
 * Live Salesforce + MongoDB verification (no secrets in stdout).
 * Usage: npx tsx scripts/live-salesforce-verify.ts [--extract]
 */
import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { createSalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../src/modules/salesforce/salesforce.service.js";
import {
  createSecurityClientWithFieldDiscovery,
  createToolingClientWithFieldDiscovery,
} from "../src/modules/salesforce/metadata/salesforce-clients-with-describe.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceProfileMetadata } from "../src/modules/salesforce/metadata/models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "../src/modules/salesforce/metadata/models/salesforce-permission-set-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-permission-metadata.model.js";
import { SalesforceFieldPermissionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-field-permission-metadata.model.js";
import { SalesforceComponentAccessMetadata } from "../src/modules/salesforce/metadata/models/salesforce-component-access-metadata.model.js";
import { SalesforceFlowMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceFlowVersionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.js";
import { createSecurityExtractionProcessor } from "../src/modules/salesforce/metadata/security-extraction.processor.js";
import { createFlowExtractionProcessor } from "../src/modules/salesforce/metadata/flow-extraction.processor.js";
import { createMongoSourceCodeStorage } from "../src/modules/salesforce/metadata/storage/source-code-storage.js";

dotenv.config();

const runExtract = process.argv.includes("--extract");

type VerifyReport = {
  connectionsFound: number;
  liveApi: Record<string, unknown>;
  mongoSnapshots: Record<string, unknown>;
  extraction?: Record<string, unknown>;
};

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);

  const report: VerifyReport = {
    connectionsFound: 0,
    liveApi: {},
    mongoSnapshots: {},
  };

  const connections = await SalesforceConnection.find({
    connectionStatus: "active",
  })
    .select("_id workspaceId connectedBy organizationName instanceUrl")
    .lean();

  report.connectionsFound = connections.length;
  if (connections.length === 0) {
    console.log(JSON.stringify({ ...report, error: "No active Salesforce connections" }, null, 2));
    await disconnectDatabase(logger);
    return;
  }

  const target = connections[0]!;
  const oauthClient = createSalesforceOAuthClient(env);
  const salesforceService = createSalesforceService({ env, oauthClient, logger });

  const workspaceId = target.workspaceId.toString();
  const userId = target.connectedBy.toString();
  const connectionId = target._id.toString();

  let access: { accessToken: string; instanceUrl: string };
  try {
    access = await salesforceService.ensureConnectionAccessToken(
      workspaceId,
      userId,
      connectionId,
    );
  } catch (error) {
    report.liveApi = {
      connectionId,
      organizationName: target.organizationName,
      tokenError: error instanceof Error ? error.message : "token_unavailable",
    };
    console.log(JSON.stringify(report, null, 2));
    await disconnectDatabase(logger);
    return;
  }

  const security = await createSecurityClientWithFieldDiscovery({
    instanceUrl: access.instanceUrl,
    accessToken: access.accessToken,
    apiVersion: env.SALESFORCE_API_VERSION,
    maxAttempts: 2,
  });
  const tooling = await createToolingClientWithFieldDiscovery({
    instanceUrl: access.instanceUrl,
    accessToken: access.accessToken,
    apiVersion: env.SALESFORCE_API_VERSION,
    maxAttempts: 2,
  });

  const liveCounts: Record<string, number | string> = {
    connectionId,
    organizationName: target.organizationName ?? "unknown",
    instanceHost: new URL(access.instanceUrl).host,
  };

  try {
    liveCounts.permissionSets = (await security.queryAllPermissionSets()).length;
  } catch (error) {
    liveCounts.permissionSetsError =
      error instanceof Error ? error.message : "query_failed";
  }

  try {
    liveCounts.objectPermissions = (await security.queryAllObjectPermissions()).length;
  } catch (error) {
    liveCounts.objectPermissionsError =
      error instanceof Error ? error.message : "query_failed";
  }

  try {
    liveCounts.fieldPermissions = (await security.queryAllFieldPermissions()).length;
  } catch (error) {
    liveCounts.fieldPermissionsError =
      error instanceof Error ? error.message : "query_failed";
  }

  try {
    liveCounts.setupEntityAccess = (await security.queryAllSetupEntityAccess()).length;
  } catch (error) {
    liveCounts.setupEntityAccessError =
      error instanceof Error ? error.message : "query_failed";
  }

  try {
    liveCounts.flowDefinitions = (await tooling.queryAllFlowDefinitions()).length;
  } catch (error) {
    liveCounts.flowDefinitionsError =
      error instanceof Error ? error.message : "query_failed";
  }

  try {
    liveCounts.flowVersions = (await tooling.queryAllFlowVersions()).length;
  } catch (error) {
    liveCounts.flowVersionsError =
      error instanceof Error ? error.message : "query_failed";
  }

  report.liveApi = liveCounts;

  const latestSecuritySnapshot = await SalesforceMetadataSnapshot.findOne({
    workspaceId: target.workspaceId,
    salesforceConnectionId: target._id,
    snapshotKind: "security_metadata",
  })
    .sort({ version: -1 })
    .lean();

  const latestFlowSnapshot = await SalesforceMetadataSnapshot.findOne({
    workspaceId: target.workspaceId,
    salesforceConnectionId: target._id,
    snapshotKind: "flow_metadata",
  })
    .sort({ version: -1 })
    .lean();

  report.mongoSnapshots = {
    security: latestSecuritySnapshot
      ? {
          snapshotId: latestSecuritySnapshot._id.toString(),
          version: latestSecuritySnapshot.version,
          status: latestSecuritySnapshot.status,
          profileCount: latestSecuritySnapshot.profileCount,
          permissionSetCount: latestSecuritySnapshot.permissionSetCount,
          grantedObjectPermissionCount:
            latestSecuritySnapshot.grantedObjectPermissionCount,
          grantedFieldPermissionCount:
            latestSecuritySnapshot.grantedFieldPermissionCount,
          componentAccessCount: latestSecuritySnapshot.componentAccessCount,
        }
      : null,
    flow: latestFlowSnapshot
      ? {
          snapshotId: latestFlowSnapshot._id.toString(),
          version: latestFlowSnapshot.version,
          status: latestFlowSnapshot.status,
          flowCount: latestFlowSnapshot.flowCount,
          flowVersionCount: latestFlowSnapshot.flowVersionCount,
          flowElementCount: latestFlowSnapshot.flowElementCount,
        }
      : null,
  };

  if (latestSecuritySnapshot) {
    const sid = latestSecuritySnapshot._id;
    report.mongoSnapshots.securityRecords = {
      profiles: await SalesforceProfileMetadata.countDocuments({ snapshotId: sid }),
      permissionSets: await SalesforcePermissionSetMetadata.countDocuments({
        snapshotId: sid,
      }),
      objectPermissions: await SalesforceObjectPermissionMetadata.countDocuments({
        snapshotId: sid,
      }),
      fieldPermissions: await SalesforceFieldPermissionMetadata.countDocuments({
        snapshotId: sid,
      }),
      componentAccess: await SalesforceComponentAccessMetadata.countDocuments({
        snapshotId: sid,
      }),
    };
  }

  if (latestFlowSnapshot) {
    const fid = latestFlowSnapshot._id;
    report.mongoSnapshots.flowRecords = {
      flows: await SalesforceFlowMetadata.countDocuments({ snapshotId: fid }),
      versions: await SalesforceFlowVersionMetadata.countDocuments({ snapshotId: fid }),
      sampleFlowApiNames: await SalesforceFlowMetadata.find({ snapshotId: fid })
        .sort({ apiName: 1 })
        .limit(5)
        .select("apiName status processType")
        .lean(),
    };
  }

  if (runExtract) {
    const sourceCodeStorage = createMongoSourceCodeStorage();
    const securityProcessor = createSecurityExtractionProcessor({
      env,
      logger,
      salesforceService,
    });
    const flowProcessor = createFlowExtractionProcessor({
      env,
      logger,
      salesforceService,
      sourceCodeStorage,
    });

    const securityJob = await MetadataExtractionJob.create({
      workspaceId: target.workspaceId,
      salesforceConnectionId: target._id,
      createdBy: target.connectedBy,
      jobType: "security_metadata",
      status: "pending",
      maxRetries: 3,
    });
    await securityProcessor.run(securityJob._id.toString());
    const securityJobAfter = await MetadataExtractionJob.findById(securityJob._id).lean();

    const flowJob = await MetadataExtractionJob.create({
      workspaceId: target.workspaceId,
      salesforceConnectionId: target._id,
      createdBy: target.connectedBy,
      jobType: "flow_metadata",
      status: "pending",
      maxRetries: 3,
    });
    await flowProcessor.run(flowJob._id.toString());
    const flowJobAfter = await MetadataExtractionJob.findById(flowJob._id).lean();

    report.extraction = {
      securityJob: securityJobAfter
        ? {
            status: securityJobAfter.status,
            partialFailure: securityJobAfter.partialFailure,
            profileCount: securityJobAfter.profileCount,
            permissionSetCount: securityJobAfter.permissionSetCount,
            grantedObjectPermissionCount:
              securityJobAfter.grantedObjectPermissionCount,
            grantedFieldPermissionCount:
              securityJobAfter.grantedFieldPermissionCount,
            componentAccessCount: securityJobAfter.componentAccessCount,
            errorMessage: securityJobAfter.errorMessage,
          }
        : null,
      flowJob: flowJobAfter
        ? {
            status: flowJobAfter.status,
            partialFailure: flowJobAfter.partialFailure,
            flowCount: flowJobAfter.flowCount,
            flowVersionCount: flowJobAfter.flowVersionCount,
            flowElementCount: flowJobAfter.flowElementCount,
            errorMessage: flowJobAfter.errorMessage,
          }
        : null,
    };
  }

  console.log(JSON.stringify(report, null, 2));
  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      error: error instanceof Error ? error.message : "verification_failed",
    }),
  );
  process.exit(1);
});