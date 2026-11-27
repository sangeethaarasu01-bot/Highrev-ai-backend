import type { FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../../database/tenant/tenant-access.js";
import { AppError } from "../../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce-connection.model.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceFlowMetadata } from "./models/salesforce-flow-metadata.model.js";
import {
  SalesforceFlowVersionMetadata,
  type SalesforceFlowVersionMetadataDocument,
} from "./models/salesforce-flow-version-metadata.model.js";
import { SalesforceFlowElementMetadata } from "./models/salesforce-flow-element-metadata.model.js";
import { SalesforceFlowConnectionMetadata } from "./models/salesforce-flow-connection-metadata.model.js";
import {
  toPublicFlow,
  toPublicFlowConnection,
  toPublicFlowElement,
  toPublicFlowVersion,
} from "./flow.mapper.js";
import type { MetadataExtractionQueue } from "./metadata-queue.js";
import type { SourceCodeStorage } from "./storage/source-code-storage.js";
import { toPublicExtractionJob } from "./metadata.mapper.js";

export type FlowExtractionServiceDeps = {
  metadataQueue: MetadataExtractionQueue;
  sourceCodeStorage: SourceCodeStorage;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

export function createFlowExtractionService(deps: FlowExtractionServiceDeps) {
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

  async function startFlowExtraction(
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
        jobType: "flow_metadata",
        status: "failed",
      });
      if (!existing) {
        throw new AppError("Failed Flow extraction job not found for retry", 404);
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
      jobType: "flow_metadata",
      status: { $in: ["pending", "processing"] },
    });
    if (active) {
      return toPublicExtractionJob(active);
    }

    const job = await MetadataExtractionJob.create({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      createdBy: userId,
      jobType: "flow_metadata",
      status: "pending",
      maxRetries: 3,
    });
    await deps.metadataQueue.enqueue(job._id.toString());
    return toPublicExtractionJob(job);
  }

  async function listFlows(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      name?: string;
      processType?: string;
      status?: string;
      namespacePrefix?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceFlowMetadata> = {
      workspaceId: query.workspaceId,
    };
    if (query.snapshotId) {
      filter.snapshotId = query.snapshotId;
    }
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.name) {
      filter.$or = [
        { apiName: new RegExp(query.name, "i") },
        { label: new RegExp(query.name, "i") },
      ];
    }
    if (query.processType) {
      filter.processType = query.processType;
    }
    if (query.status) {
      filter.status = query.status;
    }
    if (query.namespacePrefix) {
      filter.namespacePrefix = query.namespacePrefix;
    }

    const [records, total] = await Promise.all([
      SalesforceFlowMetadata.find(filter)
        .sort({ label: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceFlowMetadata.countDocuments(filter),
    ]);

    return {
      flows: records.map(toPublicFlow),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getFlow(userId: string, workspaceId: string, flowId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const record = await SalesforceFlowMetadata.findOne({
      _id: flowId,
      workspaceId,
    });
    if (!record) {
      throw new AppError("Flow metadata not found", 404);
    }
    return toPublicFlow(record);
  }

  async function listFlowVersions(
    userId: string,
    workspaceId: string,
    flowId: string,
    query: { page: number; limit: number },
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const flow = await SalesforceFlowMetadata.findOne({ _id: flowId, workspaceId });
    if (!flow) {
      throw new AppError("Flow metadata not found", 404);
    }

    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter = { flowMetadataId: flowId, workspaceId };
    const [records, total] = await Promise.all([
      SalesforceFlowVersionMetadata.find(filter)
        .sort({ versionNumber: -1 })
        .skip(skip)
        .limit(limit),
      SalesforceFlowVersionMetadata.countDocuments(filter),
    ]);

    return {
      versions: records.map(toPublicFlowVersion),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listFlowElements(
    userId: string,
    workspaceId: string,
    flowId: string,
    query: { page: number; limit: number; versionId?: string },
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const flow = await SalesforceFlowMetadata.findOne({ _id: flowId, workspaceId });
    if (!flow) {
      throw new AppError("Flow metadata not found", 404);
    }

    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceFlowElementMetadata> = {
      workspaceId,
      flowMetadataId: flowId,
    };
    if (query.versionId) {
      filter.flowVersionMetadataId = query.versionId;
    }

    const [records, total] = await Promise.all([
      SalesforceFlowElementMetadata.find(filter)
        .sort({ elementType: 1, developerName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceFlowElementMetadata.countDocuments(filter),
    ]);

    return {
      elements: records.map(toPublicFlowElement),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listFlowConnections(
    userId: string,
    workspaceId: string,
    flowId: string,
    query: { page: number; limit: number; versionId?: string },
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const flow = await SalesforceFlowMetadata.findOne({ _id: flowId, workspaceId });
    if (!flow) {
      throw new AppError("Flow metadata not found", 404);
    }

    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceFlowConnectionMetadata> = {
      workspaceId,
      flowMetadataId: flowId,
    };
    if (query.versionId) {
      filter.flowVersionMetadataId = query.versionId;
    }

    const [records, total] = await Promise.all([
      SalesforceFlowConnectionMetadata.find(filter)
        .sort({ sourceDeveloperName: 1, connectorType: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceFlowConnectionMetadata.countDocuments(filter),
    ]);

    return {
      connections: records.map(toPublicFlowConnection),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getFlowSource(
    userId: string,
    workspaceId: string,
    flowId: string,
    versionId?: string,
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const flow = await SalesforceFlowMetadata.findOne({ _id: flowId, workspaceId });
    if (!flow) {
      throw new AppError("Flow metadata not found", 404);
    }

    let versionRecord: SalesforceFlowVersionMetadataDocument | null = null;

    if (versionId) {
      versionRecord = await SalesforceFlowVersionMetadata.findOne({
        _id: versionId,
        workspaceId,
        flowMetadataId: flowId,
      }).select("+metadataStorageReference");
    }

    if (!versionRecord) {
      if (flow.salesforceActiveVersionId) {
        versionRecord = await SalesforceFlowVersionMetadata.findOne({
          workspaceId,
          flowMetadataId: flowId,
          salesforceFlowId: flow.salesforceActiveVersionId,
        }).select("+metadataStorageReference");
      }

      if (!versionRecord) {
        versionRecord = await SalesforceFlowVersionMetadata.findOne({
          workspaceId,
          flowMetadataId: flowId,
        })
          .sort({ versionNumber: -1 })
          .select("+metadataStorageReference");
      }
    }

    if (!versionRecord) {
      throw new AppError("Flow version metadata not found", 404);
    }
    if (!versionRecord.metadataAvailable || !versionRecord.metadataStorageReference) {
      throw new AppError("Flow metadata source is not available", 404);
    }

    const source = await deps.sourceCodeStorage.read(
      versionRecord.metadataStorageReference,
    );
    if (!source) {
      throw new AppError("Flow metadata source could not be retrieved", 404);
    }

    return {
      apiName: flow.apiName,
      salesforceFlowId: versionRecord.salesforceFlowId,
      versionNumber: versionRecord.versionNumber,
      metadataFormat: versionRecord.metadataFormat,
      metadataLength: versionRecord.metadataLength,
      metadataHash: versionRecord.metadataHash,
      metadata: source,
    };
  }

  return {
    startFlowExtraction,
    listFlows,
    getFlow,
    listFlowVersions,
    listFlowElements,
    listFlowConnections,
    getFlowSource,
  };
}