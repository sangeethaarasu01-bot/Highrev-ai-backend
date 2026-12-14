import type { Logger } from "pino";

import type { Types } from "mongoose";

import type { Env } from "../../../config/env.js";

import { AppError } from "../../../middleware/error-handler.js";

import type { createSalesforceService } from "../salesforce.service.js";

import { parseFlowMetadataContent } from "./flow-metadata-parser.js";

import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";

import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";

import { SalesforceFlowMetadata } from "./models/salesforce-flow-metadata.model.js";

import { SalesforceFlowVersionMetadata } from "./models/salesforce-flow-version-metadata.model.js";

import { SalesforceFlowElementMetadata } from "./models/salesforce-flow-element-metadata.model.js";

import { SalesforceFlowConnectionMetadata } from "./models/salesforce-flow-connection-metadata.model.js";

import { withSalesforceJobToken } from "./metadata-token-context.js";

import type { MetadataExtractionJobRunner } from "./metadata-queue.js";

import type { SalesforceToolingClient } from "./salesforce-tooling.client.js";

import { createToolingClientWithFieldDiscovery } from "./salesforce-clients-with-describe.js";

import {

  createSalesforceMetadataApiClient,

  type SalesforceMetadataApiClient,

} from "./salesforce-metadata-api.client.js";

import type {

  ToolingFlowDefinitionRecord,

  ToolingFlowVersionRecord,

} from "./salesforce-tooling.types.js";

import { logMetadataExtractionAudit } from "./metadata-extraction-audit.js";

import type { SourceCodeStorage } from "./storage/source-code-storage.js";

import {
  buildFlowDefinitionEntityIdMap,
  isSalesforceRecordId,
  resolveFlowDefinitionEntityId,
  sanitizeFlowDefinitionRecord,
} from "./flow-extraction.logic.js";

import {

  createEmptyExtractionCoverage,

  recordFailureReason,

  type ExtractionCoverage,

} from "./extraction-coverage.types.js";

import { resolveFlowExtractionStatus } from "./extraction-status.logic.js";

import { bulkInsertInBatches } from "./mongodb-bulk-insert.js";



export type FlowExtractionProcessorDeps = {

  env: Env;

  logger?: Logger;

  salesforceService: ReturnType<typeof createSalesforceService>;

  sourceCodeStorage: SourceCodeStorage;

  createToolingClient?: (input: {

    instanceUrl: string;

    accessToken: string;

  }) => SalesforceToolingClient | Promise<SalesforceToolingClient>;

  createMetadataApiClient?: (input: {

    instanceUrl: string;

    accessToken: string;

  }) => SalesforceMetadataApiClient;

  flowDefinitionBulkBatchSize?: number;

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



async function resolveToolingClient(

  deps: FlowExtractionProcessorDeps,

  connection: { instanceUrl: string; accessToken: string },

): Promise<SalesforceToolingClient> {

  if (deps.createToolingClient) {

    return await deps.createToolingClient(connection);

  }

  return createToolingClientWithFieldDiscovery({

    instanceUrl: connection.instanceUrl,

    accessToken: connection.accessToken,

    apiVersion: deps.env.SALESFORCE_API_VERSION,

    maxAttempts: deps.env.SALESFORCE_METADATA_MAX_RETRIES,

  });

}



async function loadVersionsForDefinition(

  definition: ToolingFlowDefinitionRecord,

  entityId: string | undefined,

  versionsByDefinition: Map<string, ToolingFlowVersionRecord[]>,

  tooling: SalesforceToolingClient,

  versionCache: Map<string, ToolingFlowVersionRecord>,

): Promise<ToolingFlowVersionRecord[]> {

  const merged: ToolingFlowVersionRecord[] = [];

  const seen = new Set<string>();



  const append = (record: ToolingFlowVersionRecord) => {

    if (seen.has(record.Id)) {

      return;

    }

    seen.add(record.Id);

    merged.push(record);

  };



  if (entityId) {

    for (const version of versionsByDefinition.get(entityId) ?? []) {

      append(version);

    }

  }



  const candidateIds = [definition.ActiveVersionId, definition.LatestVersionId].filter(
    (id): id is string => isSalesforceRecordId(id),
  );



  const missingIds = candidateIds.filter((id) => !seen.has(id));

  if (missingIds.length > 0) {

    const toFetch = missingIds.filter((id) => !versionCache.has(id));

    if (toFetch.length > 0) {

      const fetched = await tooling.queryFlowVersionsByIds(toFetch);

      for (const record of fetched) {

        versionCache.set(record.Id, record);

      }

    }

    for (const id of missingIds) {

      const cached = versionCache.get(id);

      if (cached) {

        append(cached);

      }

    }

  }



  return merged;

}



export function createFlowExtractionProcessor(

  deps: FlowExtractionProcessorDeps,

): MetadataExtractionJobRunner {

  const createMetadataApi =

    deps.createMetadataApiClient ??

    ((input) =>

      createSalesforceMetadataApiClient({

        instanceUrl: input.instanceUrl,

        accessToken: input.accessToken,

        apiVersion: deps.env.SALESFORCE_API_VERSION,

        maxAttempts: deps.env.SALESFORCE_METADATA_MAX_RETRIES,

      }));



  const definitionBulkBatchSize = deps.flowDefinitionBulkBatchSize ?? 100;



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

    let versionApiFailures = 0;

    let versionPersistFailures = 0;

    const coverage = createEmptyExtractionCoverage();



    logMetadataExtractionAudit(deps.logger, {

      action: "metadata.extraction.started",

      actorId: job.createdBy.toString(),

      workspaceId: job.workspaceId.toString(),

      salesforceConnectionId: job.salesforceConnectionId.toString(),

      jobId: job._id.toString(),

      jobType: job.jobType,

      snapshotId: snapshot._id.toString(),

      result: "processing",

    });



    try {

      const fetched = await withSalesforceJobToken(

        deps.salesforceService,

        jobId,

        async (connection) => {

          const tooling = await resolveToolingClient(deps, connection);

          const defs = await tooling.queryAllFlowDefinitions();

          const entities = await tooling.queryAllFlowDefinitionEntities();

          const vers = await tooling.queryAllFlowVersions();

          return {

            definitions: defs,

            versions: vers,

            definitionIdByKey: buildFlowDefinitionEntityIdMap(entities),

            tooling,

          };

        },

      );



      const { definitions, versions, definitionIdByKey, tooling } = fetched;

      coverage.discovered = definitions.length;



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



      const definitionDocs: Record<string, unknown>[] = [];

      const definitionMeta = new Map<

        string,

        {

          definition: ToolingFlowDefinitionRecord;

          storageKey: string;

        }

      >();



      for (const definition of definitions) {

        coverage.processed += 1;

        const sanitized = sanitizeFlowDefinitionRecord(definition);

        const storageKey = sanitized.salesforceFlowDefinitionId;

        if (definitionMeta.has(storageKey)) {

          recordFailureReason(

            coverage,

            "duplicate_flow_definition_key",

            storageKey,

          );

          coverage.failedPersist += 1;

          continue;

        }

        definitionMeta.set(storageKey, { definition, storageKey });

        definitionDocs.push({

          workspaceId: job.workspaceId,

          salesforceConnectionId: job.salesforceConnectionId,

          extractionJobId: job._id,

          snapshotId: snapshot._id,

          salesforceFlowDefinitionId: storageKey,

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

        });

      }



      const bulkResult = await bulkInsertInBatches(

        SalesforceFlowMetadata,

        definitionDocs,

        definitionBulkBatchSize,

      );

      coverage.persisted = bulkResult.inserted;

      coverage.failedPersist += bulkResult.otherErrors;

      if (bulkResult.duplicateKey > 0) {

        recordFailureReason(

          coverage,

          "duplicate_flow_definition_index",

          `duplicateKey=${bulkResult.duplicateKey}`,

        );

        coverage.failedPersist += bulkResult.duplicateKey;

      }



      const persistedFlows = await SalesforceFlowMetadata.find({

        snapshotId: snapshot._id,

      }).select("_id salesforceFlowDefinitionId apiName");

      flowCount = persistedFlows.length;



      const flowIdByStorageKey = new Map<string, Types.ObjectId>();

      for (const row of persistedFlows) {

        flowIdByStorageKey.set(row.salesforceFlowDefinitionId, row._id);

      }



      const versionCache = new Map<string, ToolingFlowVersionRecord>();

      let failedComponentCount = coverage.failedApi + coverage.failedPersist;



      for (const { definition, storageKey } of definitionMeta.values()) {

        const flowMetadataId = flowIdByStorageKey.get(storageKey);

        if (!flowMetadataId) {

          continue;

        }



        const entityId = resolveFlowDefinitionEntityId(

          definition,

          definitionIdByKey,

        );

        let definitionVersions: ToolingFlowVersionRecord[] = [];

        try {
          definitionVersions = await loadVersionsForDefinition(
            definition,
            entityId,
            versionsByDefinition,
            tooling,
            versionCache,
          );
        } catch (error) {

          versionApiFailures += 1;

          failedComponentCount += 1;

          recordFailureReason(

            coverage,

            "flow_version_fetch_failed",

            error instanceof Error ? error.message : undefined,

          );

          coverage.failedApi += 1;

          continue;

        }



        if (definitionVersions.length === 0) {

          coverage.unavailable += 1;

          continue;

        }



        const activeVersion = definitionVersions.find(

          (item) => item.Id === definition.ActiveVersionId,

        );

        const latestVersionRecord = definitionVersions.find(

          (item) => item.Id === definition.LatestVersionId,

        );



        await SalesforceFlowMetadata.updateOne(

          { _id: flowMetadataId },

          {

            $set: {

              activeVersionNumber: activeVersion?.VersionNumber,

              latestVersionNumber: latestVersionRecord?.VersionNumber,

            },

          },

        );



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

                format = decoded.trim().startsWith("<") ? "xml" : "json";

              }

            }



            if (!content) {

              coverage.unavailable += 1;

              continue;

            }



            const storage = await storeFlowMetadata(

              job,

              snapshot._id.toString(),

              version.Id,

              content,

            );



            const parsed =

              format === "json"

                ? parseFlowMetadataContent(content, "json")

                : parseFlowMetadataContent(content, "xml");



            const versionRecord = await SalesforceFlowVersionMetadata.create({

              workspaceId: job.workspaceId,

              salesforceConnectionId: job.salesforceConnectionId,

              extractionJobId: job._id,

              snapshotId: snapshot._id,

              flowMetadataId,

              salesforceFlowId: version.Id,

              salesforceFlowDefinitionId: storageKey,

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

                  flowMetadataId,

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

                  flowMetadataId,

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

          } catch (error) {

            versionPersistFailures += 1;

            failedComponentCount += 1;

            coverage.failedPersist += 1;

            recordFailureReason(

              coverage,

              "flow_version_persist_failed",

              error instanceof Error ? error.message : undefined,

            );

          }

        }

      }



      const finalStatus = resolveFlowExtractionStatus({

        coverage,

        persistedDefinitionCount: flowCount,

        versionApiFailures,

        versionPersistFailures,

      });

      const partialFailure = finalStatus === "failed_partial";

      const completedAt = new Date();



      snapshot.status = finalStatus;

      snapshot.flowCount = flowCount;

      snapshot.flowVersionCount = flowVersionCount;

      snapshot.flowElementCount = flowElementCount;

      snapshot.flowConnectionCount = flowConnectionCount;

      snapshot.failedComponentCount = failedComponentCount;

      snapshot.extractionCoverage = coverage;

      snapshot.completedAt = completedAt;

      if (partialFailure) {

        snapshot.errorSummary = buildFlowErrorSummary(coverage, flowCount);

      }

      if (flowCount === 0 && coverage.discovered > 0) {

        snapshot.errorSummary = `Discovered ${coverage.discovered} flow definitions but persisted 0`;

      }

      if (flowCount === 0 && coverage.discovered === 0) {

        snapshot.errorSummary = "No Flow definitions were discovered in the org";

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

                ? snapshot.errorSummary

                : partialFailure

                  ? snapshot.errorSummary

                  : undefined,

          },

        },

      );



      logMetadataExtractionAudit(deps.logger, {

        action:

          finalStatus === "failed"

            ? "metadata.extraction.failed"

            : partialFailure

              ? "metadata.extraction.partial"

              : "metadata.extraction.completed",

        actorId: job.createdBy.toString(),

        workspaceId: job.workspaceId.toString(),

        salesforceConnectionId: job.salesforceConnectionId.toString(),

        jobId: job._id.toString(),

        jobType: job.jobType,

        snapshotId: snapshot._id.toString(),

        result: finalStatus,

        failedComponentCount,

        errorCategory: finalStatus === "failed" ? "no_flow_definitions" : undefined,

      });

    } catch (error) {

      const message =

        error instanceof Error ? error.message : "Flow extraction failed";



      snapshot.status = "failed";

      snapshot.errorSummary = message;

      snapshot.completedAt = new Date();

      snapshot.extractionCoverage = coverage;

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



      logMetadataExtractionAudit(deps.logger, {

        action: "metadata.extraction.failed",

        actorId: job.createdBy.toString(),

        workspaceId: job.workspaceId.toString(),

        salesforceConnectionId: job.salesforceConnectionId.toString(),

        jobId: job._id.toString(),

        jobType: job.jobType,

        snapshotId: snapshot._id.toString(),

        result: "failed",

        errorCategory: "extraction_exception",

      });

    }

  }



  return { run };

}



function buildFlowErrorSummary(

  coverage: ExtractionCoverage,

  persistedDefinitions: number,

): string {

  const parts = [

    `Flow definitions discovered=${coverage.discovered} persisted=${persistedDefinitions}`,

  ];

  if (coverage.unavailable > 0) {

    parts.push(`versionsUnavailable=${coverage.unavailable}`);

  }

  if (coverage.failedApi > 0) {

    parts.push(`apiFailures=${coverage.failedApi}`);

  }

  if (coverage.failedPersist > 0) {

    parts.push(`persistFailures=${coverage.failedPersist}`);

  }

  return parts.join("; ");

}
