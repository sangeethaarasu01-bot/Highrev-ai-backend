import type { Logger } from "pino";
import type { Env } from "../../../config/env.js";
import { AppError } from "../../../middleware/error-handler.js";
import type { createSalesforceService } from "../salesforce.service.js";
import {
  parseFlowMetadataContent,
  parseFlowMetadataObject,
} from "./flow-metadata-parser.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";
import { SalesforceFlowMetadata } from "./models/salesforce-flow-metadata.model.js";
import { SalesforceFlowVersionMetadata } from "./models/salesforce-flow-version-metadata.model.js";
import { SalesforceFlowElementMetadata } from "./models/salesforce-flow-element-metadata.model.js";
import { SalesforceFlowConnectionMetadata } from "./models/salesforce-flow-connection-metadata.model.js";
import { withSalesforceJobToken } from "./metadata-token-context.js";
import type { MetadataExtractionJobRunner } from "./metadata-queue.js";
import {
  createSalesforceToolingClient,
  type SalesforceToolingClient,
} from "./salesforce-tooling.client.js";
import {
  createSalesforceMetadataApiClient,
  type SalesforceMetadataApiClient,
} from "./salesforce-metadata-api.client.js";
import type { ToolingFlowVersionRecord } from "./salesforce-tooling.types.js";
import type { SourceCodeStorage } from "./storage/source-code-storage.js";

export type FlowExtractionProcessorDeps = {
  env: Env;
  logger?: Logger;
  salesforceService: ReturnType<typeof createSalesforceService>;
  sourceCodeStorage: SourceCodeStorage;
  createToolingClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceToolingClient;
  createMetadataApiClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceMetadataApiClient;
};

function normalizeMetadataContent(
  metadata: ToolingFlowVersionRecord["Metadata"],
): { content?: string; format: "json" | "xml" } {
  if (metadata == null) {
    return { format: "json" };
  }
  if (typeof metadata === "string") {
    const trimmed = metadata.trim();
    const format =
      trimmed.startsWith("<") || trimmed.startsWith("<?xml") ? "xml" : "json";
    return { content: trimmed, format };
  }
  return {
    content: JSON.stringify(metadata),
    format: "json",
  };
}

function decodeMetadataXmlContent(content: string): string {
  const trimmed = content.trim();
  if (trimmed.startsWith("<")) {
    return trimmed;
  }
  try {
    return Buffer.from(trimmed, "base64").toString("utf8");
  } catch {
    return trimmed;
  }
}

export function createFlowExtractionProcessor(
  deps: FlowExtractionProcessorDeps,
): MetadataExtractionJobRunner {
  const createTooling =
    deps.createToolingClient ??
    ((input) =>
      createSalesforceToolingClient({
        instanceUrl: input.instanceUrl,
        accessToken: input.accessToken,
        apiVersion: deps.env.SALESFORCE_API_VERSION,
        maxAttempts: deps.env.SALESFORCE_METADATA_MAX_RETRIES,
      }));

  const createMetadataApi =
    deps.createMetadataApiClient ??
    ((input) =>
      createSalesforceMetadataApiClient({
        instanceUrl: input.instanceUrl,
        accessToken: input.accessToken,
        apiVersion: deps.env.SALESFORCE_API_VERSION,
        maxAttempts: deps.env.SALESFORCE_METADATA_MAX_RETRIES,
      }));

  async function storeFlowMetadata(
    job: {
      workspaceId: { toString(): string };
    },
    snapshotId: string,
    salesforceFlowId: string,
    content?: string,
  ) {
    if (!content) {
      return {
        metadataAvailable: false,
        metadataStorageReference: undefined,
        metadataHash: undefined,
        metadataLength: 0,
      };
    }

    const byteLength = Buffer.byteLength(content, "utf8");
    if (byteLength > deps.env.SALESFORCE_FLOW_MAX_METADATA_BYTES) {
      deps.logger?.warn(
        {
          salesforceFlowId,
          byteLength,
          max: deps.env.SALESFORCE_FLOW_MAX_METADATA_BYTES,
        },
        "Flow metadata exceeds configured inline storage maximum",
      );
      return {
        metadataAvailable: false,
        metadataStorageReference: undefined,
        metadataHash: undefined,
        metadataLength: byteLength,
      };
    }

    const stored = await deps.sourceCodeStorage.store({
      workspaceId: job.workspaceId.toString(),
      snapshotId,
      componentType: "flow_version",
      salesforceId: salesforceFlowId,
      content,
    });

    return {
      metadataAvailable: stored.stored,
      metadataStorageReference: stored.reference || undefined,
      metadataHash: stored.hash,
      metadataLength: stored.length,
    };
  }

  async function run(jobId: string): Promise<void> {
    const job = await MetadataExtractionJob.findOneAndUpdate(
      {
        _id: jobId,
        jobType: "flow_metadata",
        status: { $in: ["pending", "failed"] },
      },
      {
        $set: {
          status: "processing",
          startedAt: new Date(),
          progressPercent: 0,
          errorMessage: undefined,
          errorCode: undefined,
          failedAt: undefined,
        },
      },
      { new: true },
    );

    if (!job) {
      return;
    }

    const latestVersion =
      (await SalesforceMetadataSnapshot.findOne({
        workspaceId: job.workspaceId,
        salesforceConnectionId: job.salesforceConnectionId,
      })
        .sort({ version: -1 })
        .select("version"))?.version ?? 0;

    const snapshot = await SalesforceMetadataSnapshot.create({
      workspaceId: job.workspaceId,
      salesforceConnectionId: job.salesforceConnectionId,
      extractionJobId: job._id,
      version: latestVersion + 1,
      snapshotKind: "flow_metadata",
      status: "processing",
      salesforceApiVersion: deps.env.SALESFORCE_API_VERSION,
      startedAt: job.startedAt ?? new Date(),
    });

    let flowCount = 0;
    let flowVersionCount = 0;
    let flowElementCount = 0;
    let flowConnectionCount = 0;
    let failedComponentCount = 0;

    try {
      const { definitions, versions } = await withSalesforceJobToken(
        deps.salesforceService,
        jobId,
        async (connection) => {
          const tooling = createTooling(connection);
          const defs = await tooling.queryAllFlowDefinitions();
          const vers = await tooling.queryAllFlowVersions();
          return { definitions: defs, versions: vers };
        },
      );

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        { $set: { progressPercent: 30 } },
      );

      const versionsByDefinition = new Map<string, ToolingFlowVersionRecord[]>();
      for (const version of versions) {
        const bucket = versionsByDefinition.get(version.DefinitionId) ?? [];
        bucket.push(version);
        versionsByDefinition.set(version.DefinitionId, bucket);
      }

      for (const definition of definitions) {
        try {
          const definitionVersions =
            versionsByDefinition.get(definition.DurableId) ?? [];
          const versionNumbers = definitionVersions.map(
            (item) => item.VersionNumber,
          );
          const activeVersion = definitionVersions.find(
            (item) => item.Id === definition.ActiveVersionId,
          );
          const latestVersionRecord = definitionVersions.find(
            (item) => item.Id === definition.LatestVersionId,
          );
          const summaryVersion =
            activeVersion ?? latestVersionRecord ?? definitionVersions[0];

          let summaryParsed:
            | ReturnType<typeof parseFlowMetadataObject>
            | undefined;
          if (summaryVersion) {
            const { content, format } = normalizeMetadataContent(
              summaryVersion.Metadata,
            );
            if (content) {
              summaryParsed =
                format === "json"
                  ? parseFlowMetadataObject(JSON.parse(content), "json")
                  : parseFlowMetadataContent(content, "xml");
            }
          }

          const flowRecord = await SalesforceFlowMetadata.create({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            extractionJobId: job._id,
            snapshotId: snapshot._id,
            salesforceFlowDefinitionId: definition.DurableId,
            apiName: definition.ApiName,
            label: definition.Label,
            description: definition.Description ?? summaryParsed?.description,
            processType: definition.ProcessType,
            status: definition.IsActive ? "Active" : "Inactive",
            namespacePrefix: definition.NamespacePrefix ?? undefined,
            activeVersionNumber: activeVersion?.VersionNumber,
            latestVersionNumber: latestVersionRecord?.VersionNumber,
            salesforceActiveVersionId: definition.ActiveVersionId ?? undefined,
            salesforceLatestVersionId: definition.LatestVersionId ?? undefined,
            apiVersion: summaryParsed?.apiVersion,
            createdDate: undefined,
            lastModifiedDate: definition.LastModifiedDate
              ? new Date(definition.LastModifiedDate)
              : undefined,
            lastModifiedById: definition.LastModifiedById,
            triggerObject:
              summaryParsed?.triggerObject ??
              definition.TriggerObjectOrEventLabel ??
              undefined,
            triggerType:
              summaryParsed?.triggerType ?? definition.TriggerType ?? undefined,
            triggerEvents: summaryParsed?.triggerEvents ?? [],
            entryCondition: summaryParsed?.entryCondition,
            executionOrder: summaryParsed?.executionOrder,
            scheduledPaths: summaryParsed?.scheduledPaths ?? [],
            runMode: summaryParsed?.runInMode,
            referencedObjects: summaryParsed?.referencedObjects ?? [],
            referencedFields: summaryParsed?.referencedFields ?? [],
            invokedApexClasses: summaryParsed?.invokedApexClasses ?? [],
            subflowReferences: summaryParsed?.subflowReferences ?? [],
          });
          flowCount += 1;

          if (definitionVersions.length === 0) {
            failedComponentCount += 1;
            continue;
          }

          for (const version of definitionVersions) {
            try {
              let { content, format } = normalizeMetadataContent(version.Metadata);

              if (!content) {
                const fetched = await withSalesforceJobToken(
                  deps.salesforceService,
                  jobId,
                  async (connection) => {
                    const metadataApi = createMetadataApi(connection);
                    const records = await metadataApi.readFlowMetadata([
                      definition.ApiName,
                    ]);
                    const match = records.find(
                      (item) => item.fullName === definition.ApiName,
                    );
                    return match?.content;
                  },
                );
                if (fetched) {
                  const decoded = decodeMetadataXmlContent(fetched);
                  content = decoded;
                  format =
                    decoded.trim().startsWith("<") ? "xml" : "json";
                }
              }

              const storage = await storeFlowMetadata(
                job,
                snapshot._id.toString(),
                version.Id,
                content,
              );

              const parsed = content
                ? format === "json"
                  ? parseFlowMetadataContent(content, "json")
                  : parseFlowMetadataContent(content, "xml")
                : undefined;

              const versionRecord = await SalesforceFlowVersionMetadata.create({
                workspaceId: job.workspaceId,
                salesforceConnectionId: job.salesforceConnectionId,
                extractionJobId: job._id,
                snapshotId: snapshot._id,
                flowMetadataId: flowRecord._id,
                salesforceFlowId: version.Id,
                salesforceFlowDefinitionId: definition.DurableId,
                versionNumber: version.VersionNumber,
                status: version.Status,
                processType: version.ProcessType,
                description: version.Description ?? undefined,
                runMode: version.RunInMode ?? parsed?.runInMode,
                triggerObject:
                  parsed?.triggerObject ??
                  definition.TriggerObjectOrEventLabel ??
                  undefined,
                triggerType:
                  parsed?.triggerType ?? version.TriggerType ?? undefined,
                triggerEvents: parsed?.triggerEvents ?? [],
                entryCondition: parsed?.entryCondition,
                executionOrder: parsed?.executionOrder,
                scheduledPaths: parsed?.scheduledPaths ?? [],
                apiVersion: parsed?.apiVersion,
                createdDate: version.CreatedDate
                  ? new Date(version.CreatedDate)
                  : undefined,
                lastModifiedDate: version.LastModifiedDate
                  ? new Date(version.LastModifiedDate)
                  : undefined,
                lastModifiedById: version.LastModifiedById,
                metadataFormat: format,
                metadataLength: storage.metadataLength,
                metadataAvailable: storage.metadataAvailable,
                metadataHash: storage.metadataHash,
                metadataStorageReference: storage.metadataStorageReference,
              });
              flowVersionCount += 1;

              if (parsed) {
                for (const element of parsed.elements) {
                  await SalesforceFlowElementMetadata.create({
                    workspaceId: job.workspaceId,
                    salesforceConnectionId: job.salesforceConnectionId,
                    extractionJobId: job._id,
                    snapshotId: snapshot._id,
                    flowMetadataId: flowRecord._id,
                    flowVersionMetadataId: versionRecord._id,
                    salesforceFlowId: version.Id,
                    developerName: element.developerName,
                    label: element.label,
                    elementType: element.elementType,
                    attributes: element.attributes,
                  });
                  flowElementCount += 1;
                }

                for (const connectionItem of parsed.connections) {
                  await SalesforceFlowConnectionMetadata.create({
                    workspaceId: job.workspaceId,
                    salesforceConnectionId: job.salesforceConnectionId,
                    extractionJobId: job._id,
                    snapshotId: snapshot._id,
                    flowMetadataId: flowRecord._id,
                    flowVersionMetadataId: versionRecord._id,
                    salesforceFlowId: version.Id,
                    sourceDeveloperName: connectionItem.sourceDeveloperName,
                    targetDeveloperName: connectionItem.targetDeveloperName,
                    connectorType: connectionItem.connectorType,
                    outcomeName: connectionItem.outcomeName,
                    isDefaultPath: connectionItem.isDefaultPath,
                  });
                  flowConnectionCount += 1;
                }
              }
            } catch {
              failedComponentCount += 1;
            }
          }

          if (versionNumbers.length === 0) {
            failedComponentCount += 1;
          }
        } catch {
          failedComponentCount += 1;
        }
      }

      const partialFailure = failedComponentCount > 0;
      const completedAt = new Date();
      const finalStatus =
        flowCount === 0
          ? "failed"
          : partialFailure
            ? "failed_partial"
            : "completed";

      snapshot.status = finalStatus;
      snapshot.flowCount = flowCount;
      snapshot.flowVersionCount = flowVersionCount;
      snapshot.flowElementCount = flowElementCount;
      snapshot.flowConnectionCount = flowConnectionCount;
      snapshot.failedComponentCount = failedComponentCount;
      snapshot.completedAt = completedAt;
      if (partialFailure) {
        snapshot.errorSummary = `Failed flow components: ${failedComponentCount}`;
      }
      if (flowCount === 0) {
        snapshot.errorSummary = "No Flow definitions were extracted";
      }
      await snapshot.save();

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: finalStatus === "failed" ? "failed" : "completed",
            snapshotId: snapshot._id,
            completedAt: finalStatus === "failed" ? undefined : completedAt,
            failedAt: finalStatus === "failed" ? new Date() : undefined,
            progressPercent: 100,
            flowCount,
            flowVersionCount,
            flowElementCount,
            flowConnectionCount,
            failedComponentCount,
            partialFailure,
            errorMessage:
              finalStatus === "failed"
                ? "No Flow definitions were extracted"
                : partialFailure
                  ? `Partial Flow extraction with ${failedComponentCount} failures`
                  : undefined,
          },
        },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Flow extraction failed";

      snapshot.status = "failed";
      snapshot.errorSummary = message;
      snapshot.completedAt = new Date();
      await snapshot.save();

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "failed",
            failedAt: new Date(),
            errorMessage: message,
            errorCode:
              error instanceof AppError
                ? String(error.statusCode)
                : "FLOW_EXTRACTION_FAILED",
          },
        },
      );
    }
  }

  return { run };
}