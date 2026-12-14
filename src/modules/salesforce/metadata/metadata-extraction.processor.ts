import type { Logger } from "pino";
import type { Env } from "../../../config/env.js";
import { AppError } from "../../../middleware/error-handler.js";
import type { createSalesforceService } from "../salesforce.service.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "./models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "./models/salesforce-field-metadata.model.js";
import { SalesforceRelationshipMetadata } from "./models/salesforce-relationship-metadata.model.js";
import { parseGlobalObjectSummary, parseObjectDescribe } from "./metadata-parser.js";
import { mapPool } from "./retry.js";
import { createSalesforceRestClient, type SalesforceRestClient } from "./salesforce-rest.client.js";
import {
  createSalesforceMetadataApiClient,
  type SalesforceMetadataApiClient,
} from "./salesforce-metadata-api.client.js";
import { extractObjectSupplementMetadata } from "./object-supplement-extraction.js";
import { logMetadataExtractionAudit } from "./metadata-extraction-audit.js";
import type { MetadataExtractionJobRunner } from "./metadata-queue.js";

export type MetadataExtractionProcessorDeps = {
  env: Env;
  logger?: Logger;
  salesforceService: ReturnType<typeof createSalesforceService>;
  createRestClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceRestClient;
  createMetadataApiClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceMetadataApiClient;
};

const OBJECT_INSERT_BATCH = 100;

export function createMetadataExtractionProcessor(
  deps: MetadataExtractionProcessorDeps,
): MetadataExtractionJobRunner {
  const createRest =
    deps.createRestClient ??
    ((input) =>
      createSalesforceRestClient({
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

  async function withMetadataApi<T>(
    jobId: string,
    action: (client: SalesforceMetadataApiClient) => Promise<T>,
  ): Promise<T> {
    const job = await MetadataExtractionJob.findById(jobId);
    if (!job) {
      throw new AppError("Metadata extraction job not found", 404);
    }

    const connection = await deps.salesforceService.ensureConnectionAccessToken(
      job.workspaceId.toString(),
      job.createdBy.toString(),
      job.salesforceConnectionId.toString(),
    );

    const client = createMetadataApi({
      instanceUrl: connection.instanceUrl,
      accessToken: connection.accessToken,
    });

    try {
      return await action(client);
    } catch (error) {
      if (!(error instanceof AppError) || error.statusCode !== 401) {
        throw error;
      }

      await deps.salesforceService.refreshConnectionInternal(
        job.workspaceId.toString(),
        job.salesforceConnectionId.toString(),
      );

      const refreshed = await deps.salesforceService.ensureConnectionAccessToken(
        job.workspaceId.toString(),
        job.createdBy.toString(),
        job.salesforceConnectionId.toString(),
      );

      const retryClient = createMetadataApi({
        instanceUrl: refreshed.instanceUrl,
        accessToken: refreshed.accessToken,
      });
      return action(retryClient);
    }
  }

  async function withTokenRefresh<T>(
    jobId: string,
    action: (client: SalesforceRestClient) => Promise<T>,
  ): Promise<T> {
    const job = await MetadataExtractionJob.findById(jobId);
    if (!job) {
      throw new AppError("Metadata extraction job not found", 404);
    }

    const connection = await deps.salesforceService.ensureConnectionAccessToken(
      job.workspaceId.toString(),
      job.createdBy.toString(),
      job.salesforceConnectionId.toString(),
    );

    const client = createRest({
      instanceUrl: connection.instanceUrl,
      accessToken: connection.accessToken,
    });

    try {
      return await action(client);
    } catch (error) {
      if (!(error instanceof AppError) || error.statusCode !== 401) {
        throw error;
      }

      await deps.salesforceService.refreshConnectionInternal(
        job.workspaceId.toString(),
        job.salesforceConnectionId.toString(),
      );

      const refreshed = await deps.salesforceService.ensureConnectionAccessToken(
        job.workspaceId.toString(),
        job.createdBy.toString(),
        job.salesforceConnectionId.toString(),
      );

      const retryClient = createRest({
        instanceUrl: refreshed.instanceUrl,
        accessToken: refreshed.accessToken,
      });
      return action(retryClient);
    }
  }

  async function run(jobId: string): Promise<void> {
    const job = await MetadataExtractionJob.findOneAndUpdate(
      {
        _id: jobId,
        jobType: "object_metadata",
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
      snapshotKind: "object_metadata",
      status: "processing",
      salesforceApiVersion: deps.env.SALESFORCE_API_VERSION,
      startedAt: job.startedAt ?? new Date(),
    });

    const objectFailures: string[] = [];
    let objectCount = 0;
    let fieldCount = 0;
    let relationshipCount = 0;
    let validationRuleCount = 0;
    let recordTypeCount = 0;
    let pageLayoutCount = 0;
    let supplementFailures = 0;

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
      const globalDescribe = await withTokenRefresh(jobId, (client) =>
        client.globalDescribe(),
      );

      const objects = globalDescribe.sobjects.filter(
        (entry) => entry.queryable || entry.name.endsWith("__c") || !entry.custom,
      );

      const totalObjects = Math.max(objects.length, 1);
      let processedObjects = 0;

      await mapPool(
        objects,
        deps.env.SALESFORCE_METADATA_CONCURRENCY,
        async (summary) => {
          const failureKey = summary.name;
          try {
            const describe = await withTokenRefresh(jobId, (client) =>
              client.describeObject(summary.name),
            );
            const parsed = parseObjectDescribe(describe);
            const parsedSummary = parseGlobalObjectSummary(summary);
            const mergedObject = {
              ...parsedSummary,
              ...parsed.object,
              pluralLabel: parsed.object.pluralLabel ?? parsedSummary.pluralLabel,
            };

            await SalesforceObjectMetadata.create({
              workspaceId: job.workspaceId,
              salesforceConnectionId: job.salesforceConnectionId,
              extractionJobId: job._id,
              snapshotId: snapshot._id,
              ...mergedObject,
            });

            if (parsed.fields.length > 0) {
              const fieldDocs = parsed.fields.map((field) => ({
                workspaceId: job.workspaceId,
                salesforceConnectionId: job.salesforceConnectionId,
                extractionJobId: job._id,
                snapshotId: snapshot._id,
                ...field,
              }));

              for (let offset = 0; offset < fieldDocs.length; offset += OBJECT_INSERT_BATCH) {
                await SalesforceFieldMetadata.insertMany(
                  fieldDocs.slice(offset, offset + OBJECT_INSERT_BATCH),
                  { ordered: false },
                );
              }
              fieldCount += parsed.fields.length;
            }

            if (parsed.relationships.length > 0) {
              const relationshipDocs = parsed.relationships.map((relationship) => ({
                workspaceId: job.workspaceId,
                salesforceConnectionId: job.salesforceConnectionId,
                extractionJobId: job._id,
                snapshotId: snapshot._id,
                ...relationship,
              }));
              await SalesforceRelationshipMetadata.insertMany(relationshipDocs, {
                ordered: false,
              });
              relationshipCount += parsed.relationships.length;
            }

            objectCount += 1;
          } catch {
            objectFailures.push(failureKey);
          } finally {
            processedObjects += 1;
            const progressPercent = Math.min(
              99,
              Math.round((processedObjects / totalObjects) * 100),
            );
            await MetadataExtractionJob.updateOne(
              { _id: job._id },
              {
                $set: {
                  progressPercent,
                  objectCount,
                  fieldCount,
                  relationshipCount,
                },
              },
            );
          }
        },
      );

      if (objectCount > 0) {
        logMetadataExtractionAudit(deps.logger, {
          action: "metadata.extraction.started",
          actorId: job.createdBy.toString(),
          workspaceId: job.workspaceId.toString(),
          salesforceConnectionId: job.salesforceConnectionId.toString(),
          jobId: job._id.toString(),
          jobType: job.jobType,
          snapshotId: snapshot._id.toString(),
          result: "processing",
          componentCategory: "object_metadata_supplement",
        });

        const supplement = await extractObjectSupplementMetadata({
          job,
          snapshotId: snapshot._id,
          readBatchSize: deps.env.SALESFORCE_METADATA_READ_BATCH_SIZE,
          logger: deps.logger,
          listAndRead: async (action) => {
            await withMetadataApi(jobId, action);
          },
        });
        validationRuleCount = supplement.validationRuleCount;
        recordTypeCount = supplement.recordTypeCount;
        pageLayoutCount = supplement.pageLayoutCount;
        supplementFailures = supplement.supplementFailures;

        const supplementResult =
          supplementFailures > 0 ? "failed_partial" : "completed";
        const supplementAction =
          supplementFailures > 0
            ? "metadata.extraction.partial"
            : "metadata.extraction.completed";

        if (supplement.validationRuleCount > 0) {
          logMetadataExtractionAudit(deps.logger, {
            action: supplementAction,
            actorId: job.createdBy.toString(),
            workspaceId: job.workspaceId.toString(),
            salesforceConnectionId: job.salesforceConnectionId.toString(),
            jobId: job._id.toString(),
            jobType: job.jobType,
            snapshotId: snapshot._id.toString(),
            result: supplementResult,
            componentCategory: "validation_rule",
            failedComponentCount: supplementFailures > 0 ? supplementFailures : undefined,
            errorCategory: supplementFailures > 0 ? "supplement_read_failed" : undefined,
          });
        }
        if (supplement.recordTypeCount > 0) {
          logMetadataExtractionAudit(deps.logger, {
            action: supplementAction,
            actorId: job.createdBy.toString(),
            workspaceId: job.workspaceId.toString(),
            salesforceConnectionId: job.salesforceConnectionId.toString(),
            jobId: job._id.toString(),
            jobType: job.jobType,
            snapshotId: snapshot._id.toString(),
            result: supplementResult,
            componentCategory: "record_type",
            failedComponentCount: supplementFailures > 0 ? supplementFailures : undefined,
            errorCategory: supplementFailures > 0 ? "supplement_read_failed" : undefined,
          });
        }
        if (supplement.pageLayoutCount > 0) {
          logMetadataExtractionAudit(deps.logger, {
            action: supplementAction,
            actorId: job.createdBy.toString(),
            workspaceId: job.workspaceId.toString(),
            salesforceConnectionId: job.salesforceConnectionId.toString(),
            jobId: job._id.toString(),
            jobType: job.jobType,
            snapshotId: snapshot._id.toString(),
            result: supplementResult,
            componentCategory: "page_layout",
            failedComponentCount: supplementFailures > 0 ? supplementFailures : undefined,
            errorCategory: supplementFailures > 0 ? "supplement_read_failed" : undefined,
          });
        }
        if (supplementFailures > 0 && supplement.validationRuleCount === 0 &&
            supplement.recordTypeCount === 0 && supplement.pageLayoutCount === 0) {
          logMetadataExtractionAudit(deps.logger, {
            action: "metadata.extraction.failed",
            actorId: job.createdBy.toString(),
            workspaceId: job.workspaceId.toString(),
            salesforceConnectionId: job.salesforceConnectionId.toString(),
            jobId: job._id.toString(),
            jobType: job.jobType,
            snapshotId: snapshot._id.toString(),
            result: "failed",
            componentCategory: "object_metadata_supplement",
            failedComponentCount: supplementFailures,
            errorCategory: "supplement_read_failed",
          });
        }
      }

      const partialFailure = objectFailures.length > 0 || supplementFailures > 0;
      const completedAt = new Date();
      const finalStatus = partialFailure ? "failed_partial" : "completed";
      const jobStatus = partialFailure ? "completed" : "completed";

      snapshot.status = finalStatus;
      snapshot.objectCount = objectCount;
      snapshot.fieldCount = fieldCount;
      snapshot.relationshipCount = relationshipCount;
      snapshot.validationRuleCount = validationRuleCount;
      snapshot.recordTypeCount = recordTypeCount;
      snapshot.pageLayoutCount = pageLayoutCount;
      snapshot.failedComponentCount = objectFailures.length + supplementFailures;
      snapshot.completedAt = completedAt;
      if (partialFailure) {
        const parts = [];
        if (objectFailures.length > 0) {
          parts.push(`Failed objects: ${objectFailures.slice(0, 20).join(", ")}`);
        }
        if (supplementFailures > 0) {
          parts.push(`Object supplement failures: ${supplementFailures}`);
        }
        snapshot.errorSummary = parts.join(" · ");
      }
      await snapshot.save();

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: jobStatus,
            snapshotId: snapshot._id,
            completedAt,
            progressPercent: 100,
            objectCount,
            fieldCount,
            relationshipCount,
            validationRuleCount,
            recordTypeCount,
            pageLayoutCount,
            failedComponentCount: objectFailures.length + supplementFailures,
            partialFailure,
            errorMessage: partialFailure
              ? `Partial extraction completed with ${objectFailures.length} object failures and ${supplementFailures} supplement failures`
              : undefined,
          },
        },
      );

      logMetadataExtractionAudit(deps.logger, {
        action: partialFailure ? "metadata.extraction.partial" : "metadata.extraction.completed",
        actorId: job.createdBy.toString(),
        workspaceId: job.workspaceId.toString(),
        salesforceConnectionId: job.salesforceConnectionId.toString(),
        jobId: job._id.toString(),
        jobType: job.jobType,
        snapshotId: snapshot._id.toString(),
        result: finalStatus,
        failedComponentCount: objectFailures.length + supplementFailures,
      });

      if (objectCount === 0) {
        snapshot.status = "failed";
        snapshot.errorSummary = "No Salesforce objects were extracted";
        await snapshot.save();
        await MetadataExtractionJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: "failed",
              failedAt: new Date(),
              errorMessage: "No Salesforce objects were extracted",
              partialFailure: true,
            },
          },
        );
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Metadata extraction failed";

      const hasExtractedObjects = objectCount > 0;
      snapshot.status = hasExtractedObjects ? "failed_partial" : "failed";
      snapshot.objectCount = objectCount;
      snapshot.fieldCount = fieldCount;
      snapshot.relationshipCount = relationshipCount;
      snapshot.validationRuleCount = validationRuleCount;
      snapshot.recordTypeCount = recordTypeCount;
      snapshot.pageLayoutCount = pageLayoutCount;
      snapshot.errorSummary = message;
      snapshot.completedAt = new Date();
      await snapshot.save();

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: hasExtractedObjects ? "completed" : "failed",
            snapshotId: snapshot._id,
            completedAt: hasExtractedObjects ? new Date() : undefined,
            failedAt: hasExtractedObjects ? undefined : new Date(),
            progressPercent: hasExtractedObjects ? 100 : undefined,
            objectCount,
            fieldCount,
            relationshipCount,
            validationRuleCount,
            recordTypeCount,
            pageLayoutCount,
            partialFailure: hasExtractedObjects,
            errorMessage: message,
            errorCode:
              error instanceof AppError
                ? String(error.statusCode)
                : "EXTRACTION_FAILED",
          },
        },
      );

      logMetadataExtractionAudit(deps.logger, {
        action: hasExtractedObjects
          ? "metadata.extraction.partial"
          : "metadata.extraction.failed",
        actorId: job.createdBy.toString(),
        workspaceId: job.workspaceId.toString(),
        salesforceConnectionId: job.salesforceConnectionId.toString(),
        jobId: job._id.toString(),
        jobType: job.jobType,
        snapshotId: snapshot._id.toString(),
        result: hasExtractedObjects ? "failed_partial" : "failed",
        errorCategory: "extraction_exception",
      });
    }
  }

  return { run };
}