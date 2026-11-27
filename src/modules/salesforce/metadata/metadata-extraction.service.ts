import type { FilterQuery, Types } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../../database/tenant/tenant-access.js";
import { AppError } from "../../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce-connection.model.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "./models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "./models/salesforce-field-metadata.model.js";
import { SalesforceRelationshipMetadata } from "./models/salesforce-relationship-metadata.model.js";
import {
  toPublicExtractionJob,
  toPublicFieldMetadata,
  toPublicObjectMetadata,
  toPublicRelationshipMetadata,
  toPublicSnapshot,
} from "./metadata.mapper.js";
import type { MetadataExtractionQueue } from "./metadata-queue.js";

export type MetadataExtractionServiceDeps = {
  metadataQueue: MetadataExtractionQueue;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

export function createMetadataExtractionService(deps: MetadataExtractionServiceDeps) {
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

  async function startExtraction(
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
        jobType: "object_metadata",
        status: "failed",
      });
      if (!existing) {
        throw new AppError("Failed extraction job not found for retry", 404);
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
      jobType: "object_metadata",
      status: { $in: ["pending", "processing"] },
    });
    if (active) {
      return toPublicExtractionJob(active);
    }

    const job = await MetadataExtractionJob.create({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      createdBy: userId,
      jobType: "object_metadata",
      status: "pending",
      maxRetries: 3,
    });

    await deps.metadataQueue.enqueue(job._id.toString());
    return toPublicExtractionJob(job);
  }

  async function listJobs(
    userId: string,
    workspaceId: string,
    salesforceConnectionId: string | undefined,
    page: number,
    limit: number,
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const { skip } = parsePagination(page, limit);
    const filter: FilterQuery<typeof MetadataExtractionJob> = { workspaceId };
    if (salesforceConnectionId) {
      filter.salesforceConnectionId = salesforceConnectionId;
    }

    const [jobs, total] = await Promise.all([
      MetadataExtractionJob.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      MetadataExtractionJob.countDocuments(filter),
    ]);

    return {
      jobs: jobs.map(toPublicExtractionJob),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getJob(userId: string, workspaceId: string, jobId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const job = await MetadataExtractionJob.findOne({ _id: jobId, workspaceId });
    if (!job) {
      throw new AppError("Metadata extraction job not found", 404);
    }
    return toPublicExtractionJob(job);
  }

  async function listSnapshots(
    userId: string,
    workspaceId: string,
    salesforceConnectionId: string | undefined,
    page: number,
    limit: number,
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const { skip } = parsePagination(page, limit);
    const filter: FilterQuery<typeof SalesforceMetadataSnapshot> = { workspaceId };
    if (salesforceConnectionId) {
      filter.salesforceConnectionId = salesforceConnectionId;
    }

    const [snapshots, total] = await Promise.all([
      SalesforceMetadataSnapshot.find(filter)
        .sort({ version: -1 })
        .skip(skip)
        .limit(limit),
      SalesforceMetadataSnapshot.countDocuments(filter),
    ]);

    return {
      snapshots: snapshots.map(toPublicSnapshot),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listObjects(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      custom?: boolean;
      apiName?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceObjectMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.custom !== undefined) {
      filter.custom = query.custom;
    }
    if (query.apiName) {
      filter.apiName = query.apiName;
    }

    const [objects, total] = await Promise.all([
      SalesforceObjectMetadata.find(filter)
        .sort({ apiName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceObjectMetadata.countDocuments(filter),
    ]);

    return {
      objects: objects.map(toPublicObjectMetadata),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getObject(userId: string, workspaceId: string, objectId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const object = await SalesforceObjectMetadata.findOne({
      _id: objectId,
      workspaceId,
    });
    if (!object) {
      throw new AppError("Salesforce object metadata not found", 404);
    }
    return toPublicObjectMetadata(object);
  }

  async function listObjectFields(
    userId: string,
    workspaceId: string,
    objectId: string,
    page: number,
    limit: number,
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const object = await SalesforceObjectMetadata.findOne({
      _id: objectId,
      workspaceId,
    });
    if (!object) {
      throw new AppError("Salesforce object metadata not found", 404);
    }

    const { skip } = parsePagination(page, limit);
    const filter = {
      workspaceId,
      snapshotId: object.snapshotId,
      objectApiName: object.apiName,
    };

    const [fields, total] = await Promise.all([
      SalesforceFieldMetadata.find(filter).sort({ apiName: 1 }).skip(skip).limit(limit),
      SalesforceFieldMetadata.countDocuments(filter),
    ]);

    return {
      object: toPublicObjectMetadata(object),
      fields: fields.map(toPublicFieldMetadata),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listRelationships(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      relationshipType?: string;
      sourceObject?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceRelationshipMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId as unknown as Types.ObjectId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.relationshipType) {
      filter.relationshipType = query.relationshipType;
    }
    if (query.sourceObject) {
      filter.sourceObject = query.sourceObject;
    }

    const [relationships, total] = await Promise.all([
      SalesforceRelationshipMetadata.find(filter)
        .sort({ sourceObject: 1, relationshipName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceRelationshipMetadata.countDocuments(filter),
    ]);

    return {
      relationships: relationships.map(toPublicRelationshipMetadata),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  return {
    startExtraction,
    listJobs,
    getJob,
    listSnapshots,
    listObjects,
    getObject,
    listObjectFields,
    listRelationships,
  };
}