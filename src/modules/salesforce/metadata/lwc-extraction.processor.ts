import type { Logger } from "pino";
import type { Env } from "../../../config/env.js";
import { AppError } from "../../../middleware/error-handler.js";
import type { createSalesforceService } from "../salesforce.service.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";
import { SalesforceLwcBundleMetadata } from "./models/salesforce-lwc-bundle-metadata.model.js";
import { SalesforceLwcResourceMetadata } from "./models/salesforce-lwc-resource-metadata.model.js";
import { withSalesforceJobToken } from "./metadata-token-context.js";
import type { MetadataExtractionJobRunner } from "./metadata-queue.js";
import {
  createSalesforceToolingClient,
  type SalesforceToolingClient,
} from "./salesforce-tooling.client.js";
import { logMetadataExtractionAudit } from "./metadata-extraction-audit.js";

export type LwcExtractionProcessorDeps = {
  env: Env;
  logger?: Logger;
  salesforceService: ReturnType<typeof createSalesforceService>;
  createToolingClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceToolingClient;
};

function previewSource(source: string | null | undefined, maxBytes: number) {
  if (!source) {
    return { preview: undefined, length: 0, truncated: false };
  }
  const length = Buffer.byteLength(source, "utf8");
  if (length <= maxBytes) {
    return { preview: source, length, truncated: false };
  }
  const preview = source.slice(0, maxBytes);
  return { preview, length, truncated: true };
}

export function createLwcExtractionProcessor(
  deps: LwcExtractionProcessorDeps,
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

  async function run(jobId: string): Promise<void> {
    const job = await MetadataExtractionJob.findOneAndUpdate(
      {
        _id: jobId,
        jobType: "lwc_metadata",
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
      snapshotKind: "lwc_metadata",
      status: "processing",
      salesforceApiVersion: deps.env.SALESFORCE_API_VERSION,
      startedAt: job.startedAt ?? new Date(),
    });

    let lwcBundleCount = 0;
    let lwcResourceCount = 0;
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
      const bundles = await withSalesforceJobToken(
        deps.salesforceService,
        jobId,
        async (connection) => {
          const client = createTooling(connection);
          return client.queryAllLwcBundles();
        },
      );

      const resources = await withSalesforceJobToken(
        deps.salesforceService,
        jobId,
        async (connection) => {
          const client = createTooling(connection);
          return client.queryAllLwcResources();
        },
      );

      const resourceCountByBundle = new Map<string, number>();
      for (const resource of resources) {
        resourceCountByBundle.set(
          resource.LightningComponentBundleId,
          (resourceCountByBundle.get(resource.LightningComponentBundleId) ?? 0) + 1,
        );
      }

      for (const record of bundles) {
        try {
          await SalesforceLwcBundleMetadata.create({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            extractionJobId: job._id,
            snapshotId: snapshot._id,
            salesforceId: record.Id,
            developerName: record.DeveloperName,
            masterLabel: record.MasterLabel,
            namespacePrefix: record.NamespacePrefix ?? undefined,
            apiVersion: record.ApiVersion,
            isExposed: record.IsExposed ?? false,
            lastModifiedDate: record.LastModifiedDate
              ? new Date(record.LastModifiedDate)
              : undefined,
            resourceCount: resourceCountByBundle.get(record.Id) ?? 0,
          });
          lwcBundleCount += 1;
        } catch (error) {
          failedComponentCount += 1;
          deps.logger?.warn(
            { bundleId: record.Id, error },
            "Failed to persist LWC bundle metadata",
          );
        }
      }

      const maxSource = deps.env.SALESFORCE_APEX_MAX_SOURCE_BYTES;

      for (const record of resources) {
        try {
          const { preview, length, truncated } = previewSource(record.Source, maxSource);
          await SalesforceLwcResourceMetadata.create({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            extractionJobId: job._id,
            snapshotId: snapshot._id,
            bundleSalesforceId: record.LightningComponentBundleId,
            salesforceId: record.Id,
            filePath: record.FilePath,
            format: record.Format,
            sourcePreview: preview,
            sourceLength: length,
            sourceTruncated: truncated,
          });
          lwcResourceCount += 1;
        } catch (error) {
          failedComponentCount += 1;
          deps.logger?.warn(
            { resourceId: record.Id, error },
            "Failed to persist LWC resource metadata",
          );
        }
      }

      const partialFailure = failedComponentCount > 0;
      const completedAt = new Date();
      const finalStatus =
        lwcBundleCount + lwcResourceCount === 0
          ? "failed"
          : partialFailure
            ? "failed_partial"
            : "completed";

      snapshot.status = finalStatus;
      snapshot.lwcBundleCount = lwcBundleCount;
      snapshot.lwcResourceCount = lwcResourceCount;
      snapshot.failedComponentCount = failedComponentCount;
      snapshot.completedAt = completedAt;
      if (partialFailure) {
        snapshot.errorSummary = `Failed components: ${failedComponentCount}`;
      }
      if (lwcBundleCount + lwcResourceCount === 0) {
        snapshot.errorSummary = "No Lightning Web Component bundles or resources were extracted";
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
            lwcBundleCount,
            lwcResourceCount,
            failedComponentCount,
            partialFailure,
            errorMessage:
              finalStatus === "failed"
                ? snapshot.errorSummary
                : partialFailure
                  ? `Partial LWC extraction with ${failedComponentCount} failures`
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
        errorCategory: finalStatus === "failed" ? "no_lwc_components" : undefined,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "LWC extraction failed";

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
                : "LWC_EXTRACTION_FAILED",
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