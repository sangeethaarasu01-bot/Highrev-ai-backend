import type { FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../../database/tenant/tenant-access.js";
import { AppError } from "../../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce-connection.model.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceLwcBundleMetadata } from "./models/salesforce-lwc-bundle-metadata.model.js";
import { SalesforceLwcResourceMetadata } from "./models/salesforce-lwc-resource-metadata.model.js";
import { toPublicLwcBundle, toPublicLwcResource } from "./lwc.mapper.js";
import type { MetadataExtractionQueue } from "./metadata-queue.js";
import { toPublicExtractionJob } from "./metadata.mapper.js";

export type LwcExtractionServiceDeps = {
  metadataQueue: MetadataExtractionQueue;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

export function createLwcExtractionService(deps: LwcExtractionServiceDeps) {
  async function assertConnectionInWorkspace(
    workspaceId: string,
    salesforceConnectionId: string,
  ): Promise<void> {
    const exists = await SalesforceConnection.exists({
      _id: salesforceConnectionId,
      workspaceId,
      connectionStatus: { $ne: "revoked" },
    });
    if (!exists) {
      throw new AppError("Salesforce connection not found for workspace", 404);
    }
  }

  async function startLwcExtraction(
    userId: string,
    input: {
      workspaceId: string;
      salesforceConnectionId: string;
      retryFailedJobId?: string;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, input.workspaceId);
    await assertConnectionInWorkspace(input.workspaceId, input.salesforceConnectionId);

    if (input.retryFailedJobId) {
      const existing = await MetadataExtractionJob.findOne({
        _id: input.retryFailedJobId,
        workspaceId: input.workspaceId,
        salesforceConnectionId: input.salesforceConnectionId,
        jobType: "lwc_metadata",
        status: "failed",
      });
      if (!existing) {
        throw new AppError("Failed LWC extraction job not found for retry", 404);
      }
      if (existing.retryCount >= existing.maxRetries) {
        throw new AppError("Maximum extraction retry attempts exceeded", 400);
      }
      existing.status = "pending";
      existing.retryCount += 1;
      existing.errorMessage = undefined;
      existing.errorCode = undefined;
      existing.failedAt = undefined;
      await existing.save();
      await deps.metadataQueue.enqueue(existing._id.toString());
      return toPublicExtractionJob(existing);
    }

    const active = await MetadataExtractionJob.findOne({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      jobType: "lwc_metadata",
      status: { $in: ["pending", "processing"] },
    });
    if (active) {
      return toPublicExtractionJob(active);
    }

    const job = await MetadataExtractionJob.create({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      createdBy: userId,
      jobType: "lwc_metadata",
      status: "pending",
      maxRetries: 3,
    });
    await deps.metadataQueue.enqueue(job._id.toString());
    return toPublicExtractionJob(job);
  }

  async function listBundles(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      developerName?: string;
      namespacePrefix?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceLwcBundleMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.developerName) {
      filter.developerName = new RegExp(query.developerName, "i");
    }
    if (query.namespacePrefix) {
      filter.namespacePrefix = query.namespacePrefix;
    }

    const [records, total] = await Promise.all([
      SalesforceLwcBundleMetadata.find(filter)
        .sort({ developerName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceLwcBundleMetadata.countDocuments(filter),
    ]);

    return {
      bundles: records.map(toPublicLwcBundle),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listResources(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      bundleSalesforceId?: string;
      filePath?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceLwcResourceMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.bundleSalesforceId) {
      filter.bundleSalesforceId = query.bundleSalesforceId;
    }
    if (query.filePath) {
      filter.filePath = new RegExp(query.filePath, "i");
    }

    const [records, total] = await Promise.all([
      SalesforceLwcResourceMetadata.find(filter)
        .sort({ filePath: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceLwcResourceMetadata.countDocuments(filter),
    ]);

    return {
      resources: records.map(toPublicLwcResource),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  return {
    startLwcExtraction,
    listBundles,
    listResources,
  };
}