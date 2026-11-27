import type { FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../../database/tenant/tenant-access.js";
import { AppError } from "../../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce-connection.model.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceApexClassMetadata } from "./models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "./models/salesforce-apex-trigger-metadata.model.js";
import { toPublicApexClass, toPublicApexTrigger } from "./apex.mapper.js";
import type { MetadataExtractionQueue } from "./metadata-queue.js";
import type { SourceCodeStorage } from "./storage/source-code-storage.js";
import { toPublicExtractionJob } from "./metadata.mapper.js";

export type ApexExtractionServiceDeps = {
  metadataQueue: MetadataExtractionQueue;
  sourceCodeStorage: SourceCodeStorage;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

export function createApexExtractionService(deps: ApexExtractionServiceDeps) {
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

  async function startApexExtraction(
    userId: string,
    input: {
      workspaceId: string;
      salesforceConnectionId: string;
      retryFailedJobId?: string;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, input.workspaceId);
    await assertConnectionInWorkspace(
      input.workspaceId,
      input.salesforceConnectionId,
    );

    if (input.retryFailedJobId) {
      const existing = await MetadataExtractionJob.findOne({
        _id: input.retryFailedJobId,
        workspaceId: input.workspaceId,
        salesforceConnectionId: input.salesforceConnectionId,
        jobType: "apex_metadata",
        status: "failed",
      });
      if (!existing) {
        throw new AppError("Failed Apex extraction job not found for retry", 404);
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
      jobType: "apex_metadata",
      status: { $in: ["pending", "processing"] },
    });
    if (active) {
      return toPublicExtractionJob(active);
    }

    const job = await MetadataExtractionJob.create({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      createdBy: userId,
      jobType: "apex_metadata",
      status: "pending",
      maxRetries: 3,
    });
    await deps.metadataQueue.enqueue(job._id.toString());
    return toPublicExtractionJob(job);
  }

  async function listClasses(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      name?: string;
      namespacePrefix?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceApexClassMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.name) {
      filter.name = new RegExp(query.name, "i");
    }
    if (query.namespacePrefix) {
      filter.namespacePrefix = query.namespacePrefix;
    }

    const [records, total] = await Promise.all([
      SalesforceApexClassMetadata.find(filter)
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceApexClassMetadata.countDocuments(filter),
    ]);

    return {
      classes: records.map(toPublicApexClass),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getClass(userId: string, workspaceId: string, classId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const record = await SalesforceApexClassMetadata.findOne({
      _id: classId,
      workspaceId,
    });
    if (!record) {
      throw new AppError("Apex class metadata not found", 404);
    }
    return toPublicApexClass(record);
  }

  async function getClassSource(userId: string, workspaceId: string, classId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const record = await SalesforceApexClassMetadata.findOne({
      _id: classId,
      workspaceId,
    });
    if (!record) {
      throw new AppError("Apex class metadata not found", 404);
    }
    if (!record.sourceCodeAvailable || !record.sourceCodeStorageReference) {
      throw new AppError("Source code is not available for this Apex class", 404);
    }

    const sourceCode = await deps.sourceCodeStorage.read(
      record.sourceCodeStorageReference,
    );
    if (!sourceCode) {
      throw new AppError("Source code could not be retrieved", 404);
    }

    return {
      salesforceId: record.salesforceId,
      name: record.name,
      sourceCodeLength: record.sourceCodeLength,
      sourceCodeHash: record.sourceCodeHash,
      sourceCode,
    };
  }

  async function listTriggers(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      name?: string;
      namespacePrefix?: string;
      relatedObject?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceApexTriggerMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.name) {
      filter.name = new RegExp(query.name, "i");
    }
    if (query.namespacePrefix) {
      filter.namespacePrefix = query.namespacePrefix;
    }
    if (query.relatedObject) {
      filter.relatedObject = query.relatedObject;
    }

    const [records, total] = await Promise.all([
      SalesforceApexTriggerMetadata.find(filter)
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceApexTriggerMetadata.countDocuments(filter),
    ]);

    return {
      triggers: records.map(toPublicApexTrigger),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getTrigger(userId: string, workspaceId: string, triggerId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const record = await SalesforceApexTriggerMetadata.findOne({
      _id: triggerId,
      workspaceId,
    });
    if (!record) {
      throw new AppError("Apex trigger metadata not found", 404);
    }
    return toPublicApexTrigger(record);
  }

  async function getTriggerSource(
    userId: string,
    workspaceId: string,
    triggerId: string,
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const record = await SalesforceApexTriggerMetadata.findOne({
      _id: triggerId,
      workspaceId,
    });
    if (!record) {
      throw new AppError("Apex trigger metadata not found", 404);
    }
    if (!record.sourceCodeAvailable || !record.sourceCodeStorageReference) {
      throw new AppError("Source code is not available for this Apex trigger", 404);
    }

    const sourceCode = await deps.sourceCodeStorage.read(
      record.sourceCodeStorageReference,
    );
    if (!sourceCode) {
      throw new AppError("Source code could not be retrieved", 404);
    }

    return {
      salesforceId: record.salesforceId,
      name: record.name,
      relatedObject: record.relatedObject,
      sourceCodeLength: record.sourceCodeLength,
      sourceCodeHash: record.sourceCodeHash,
      sourceCode,
    };
  }

  return {
    startApexExtraction,
    listClasses,
    getClass,
    getClassSource,
    listTriggers,
    getTrigger,
    getTriggerSource,
  };
}