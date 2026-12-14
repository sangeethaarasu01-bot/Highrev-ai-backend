import type { Logger } from "pino";
import type { Env } from "../../../config/env.js";
import { AppError } from "../../../middleware/error-handler.js";
import type { createSalesforceService } from "../salesforce.service.js";
import { parseTriggerEvents } from "./apex-parser.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";
import { SalesforceApexClassMetadata } from "./models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "./models/salesforce-apex-trigger-metadata.model.js";
import { withSalesforceJobToken } from "./metadata-token-context.js";
import type { MetadataExtractionJobRunner } from "./metadata-queue.js";
import {
  createSalesforceToolingClient,
  type SalesforceToolingClient,
} from "./salesforce-tooling.client.js";
import type { SourceCodeStorage } from "./storage/source-code-storage.js";
import { logMetadataExtractionAudit } from "./metadata-extraction-audit.js";

export type ApexExtractionProcessorDeps = {
  env: Env;
  logger?: Logger;
  salesforceService: ReturnType<typeof createSalesforceService>;
  sourceCodeStorage: SourceCodeStorage;
  createToolingClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceToolingClient;
};

export function createApexExtractionProcessor(
  deps: ApexExtractionProcessorDeps,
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

  async function storeSource(
    job: {
      workspaceId: { toString(): string };
    },
    snapshotId: string,
    componentType: "apex_class" | "apex_trigger",
    salesforceId: string,
    body?: string | null,
  ) {
    if (!body) {
      return {
        sourceCodeAvailable: false,
        sourceCodeStorageReference: undefined,
        sourceCodeHash: undefined,
        sourceCodeLength: 0,
      };
    }

    const byteLength = Buffer.byteLength(body, "utf8");
    if (byteLength > deps.env.SALESFORCE_APEX_MAX_SOURCE_BYTES) {
      deps.logger?.warn(
        {
          componentType,
          salesforceId,
          byteLength,
          max: deps.env.SALESFORCE_APEX_MAX_SOURCE_BYTES,
        },
        "Apex source exceeds configured inline storage maximum",
      );
      return {
        sourceCodeAvailable: false,
        sourceCodeStorageReference: undefined,
        sourceCodeHash: undefined,
        sourceCodeLength: byteLength,
      };
    }

    const stored = await deps.sourceCodeStorage.store({
      workspaceId: job.workspaceId.toString(),
      snapshotId,
      componentType,
      salesforceId,
      content: body,
    });

    return {
      sourceCodeAvailable: stored.stored,
      sourceCodeStorageReference: stored.reference || undefined,
      sourceCodeHash: stored.hash,
      sourceCodeLength: stored.length,
    };
  }

  async function run(jobId: string): Promise<void> {
    const job = await MetadataExtractionJob.findOneAndUpdate(
      {
        _id: jobId,
        jobType: "apex_metadata",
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
      snapshotKind: "apex_metadata",
      status: "processing",
      salesforceApiVersion: deps.env.SALESFORCE_API_VERSION,
      startedAt: job.startedAt ?? new Date(),
    });

    let apexClassCount = 0;
    let apexTriggerCount = 0;
    let failedComponentCount = 0;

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
      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        { $set: { progressPercent: 10 } },
      );

      const apexClasses = await withSalesforceJobToken(
        deps.salesforceService,
        jobId,
        async (connection) => {
          const client = createTooling(connection);
          return client.queryAllApexClasses();
        },
      );

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        { $set: { progressPercent: 45 } },
      );

      for (const record of apexClasses) {
        try {
          const source = await storeSource(
            job,
            snapshot._id.toString(),
            "apex_class",
            record.Id,
            record.Body,
          );

          await SalesforceApexClassMetadata.create({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            extractionJobId: job._id,
            snapshotId: snapshot._id,
            salesforceId: record.Id,
            name: record.Name,
            namespacePrefix: record.NamespacePrefix ?? undefined,
            apiVersion: record.ApiVersion,
            status: record.Status,
            lastModifiedDate: record.LastModifiedDate
              ? new Date(record.LastModifiedDate)
              : undefined,
            lastModifiedById: record.LastModifiedById,
            isValid: record.IsValid ?? undefined,
            ...source,
          });
          apexClassCount += 1;
        } catch {
          failedComponentCount += 1;
        }
      }

      const apexTriggers = await withSalesforceJobToken(
        deps.salesforceService,
        jobId,
        async (connection) => {
          const client = createTooling(connection);
          return client.queryAllApexTriggers();
        },
      );

      for (const record of apexTriggers) {
        try {
          const source = await storeSource(
            job,
            snapshot._id.toString(),
            "apex_trigger",
            record.Id,
            record.Body,
          );

          await SalesforceApexTriggerMetadata.create({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            extractionJobId: job._id,
            snapshotId: snapshot._id,
            salesforceId: record.Id,
            name: record.Name,
            relatedObject: record.TableEnumOrId,
            namespacePrefix: record.NamespacePrefix ?? undefined,
            apiVersion: record.ApiVersion,
            status: record.Status,
            lastModifiedDate: record.LastModifiedDate
              ? new Date(record.LastModifiedDate)
              : undefined,
            lastModifiedById: record.LastModifiedById,
            triggerEvents: parseTriggerEvents(record),
            ...source,
          });
          apexTriggerCount += 1;
        } catch {
          failedComponentCount += 1;
        }
      }

      const partialFailure = failedComponentCount > 0;
      const completedAt = new Date();
      const finalStatus =
        apexClassCount + apexTriggerCount === 0
          ? "failed"
          : partialFailure
            ? "failed_partial"
            : "completed";

      snapshot.status = finalStatus;
      snapshot.apexClassCount = apexClassCount;
      snapshot.apexTriggerCount = apexTriggerCount;
      snapshot.failedComponentCount = failedComponentCount;
      snapshot.completedAt = completedAt;
      if (partialFailure) {
        snapshot.errorSummary = `Failed components: ${failedComponentCount}`;
      }
      if (apexClassCount + apexTriggerCount === 0) {
        snapshot.errorSummary = "No Apex classes or triggers were extracted";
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
            apexClassCount,
            apexTriggerCount,
            failedComponentCount,
            partialFailure,
            errorMessage:
              finalStatus === "failed"
                ? "No Apex classes or triggers were extracted"
                : partialFailure
                  ? `Partial Apex extraction with ${failedComponentCount} failures`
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
        errorCategory: finalStatus === "failed" ? "no_apex_components" : undefined,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Apex extraction failed";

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
                : "APEX_EXTRACTION_FAILED",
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