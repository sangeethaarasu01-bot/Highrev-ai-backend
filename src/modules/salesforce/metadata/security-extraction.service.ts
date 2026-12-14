import type { FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../../database/tenant/tenant-access.js";
import { AppError } from "../../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce-connection.model.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceProfileMetadata } from "./models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "./models/salesforce-permission-set-metadata.model.js";
import { SalesforcePermissionSetGroupMetadata } from "./models/salesforce-permission-set-group-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "./models/salesforce-object-permission-metadata.model.js";
import { SalesforceFieldPermissionMetadata } from "./models/salesforce-field-permission-metadata.model.js";
import { SalesforceSystemPermissionMetadata } from "./models/salesforce-system-permission-metadata.model.js";
import { SalesforceComponentAccessMetadata } from "./models/salesforce-component-access-metadata.model.js";
import {
  SECURITY_METADATA_DISCLAIMER,
  toPublicComponentAccess,
  toPublicFieldPermission,
  toPublicObjectPermission,
  toPublicPermissionSet,
  toPublicPermissionSetGroup,
  toPublicProfile,
  toPublicSystemPermission,
} from "./security.mapper.js";
import type { MetadataExtractionQueue } from "./metadata-queue.js";
import { toPublicExtractionJob } from "./metadata.mapper.js";

export type SecurityExtractionServiceDeps = {
  metadataQueue: MetadataExtractionQueue;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

function applyWorkspaceSnapshotFilter(
  workspaceId: string,
  filter: Record<string, unknown>,
  query: {
    snapshotId?: string;
    salesforceConnectionId?: string;
  },
) {
  filter.workspaceId = workspaceId;
  if (query.snapshotId) {
    filter.snapshotId = query.snapshotId;
  }
  if (query.salesforceConnectionId) {
    filter.salesforceConnectionId = query.salesforceConnectionId;
  }
}

function applyParentFilter(
  filter: Record<string, unknown>,
  query: {
    parentKind?: "profile" | "permission_set";
    parentId?: string;
  },
) {
  if (!query.parentId) {
    if (query.parentKind) {
      filter.parentKind = query.parentKind;
    }
    return;
  }

  if (query.parentKind === "profile") {
    filter.parentKind = "profile";
    filter.profileMetadataId = query.parentId;
    return;
  }
  if (query.parentKind === "permission_set") {
    filter.parentKind = "permission_set";
    filter.permissionSetMetadataId = query.parentId;
    return;
  }

  filter.$or = [
    { profileMetadataId: query.parentId },
    { permissionSetMetadataId: query.parentId },
  ];
}

export function createSecurityExtractionService(deps: SecurityExtractionServiceDeps) {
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

  async function startSecurityExtraction(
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
        jobType: "security_metadata",
        status: "failed",
      });
      if (!existing) {
        throw new AppError("Failed security extraction job not found for retry", 404);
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
      jobType: "security_metadata",
      status: { $in: ["pending", "processing"] },
    });
    if (active) {
      return toPublicExtractionJob(active);
    }

    const job = await MetadataExtractionJob.create({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      createdBy: userId,
      jobType: "security_metadata",
      status: "pending",
      maxRetries: 3,
    });
    await deps.metadataQueue.enqueue(job._id.toString());
    return toPublicExtractionJob(job);
  }

  async function listProfiles(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      name?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceProfileMetadata> = {};
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    if (query.name) {
      filter.$or = [
        { name: new RegExp(query.name, "i") },
        { label: new RegExp(query.name, "i") },
      ];
    }

    const [records, total] = await Promise.all([
      SalesforceProfileMetadata.find(filter)
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceProfileMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      profiles: records.map(toPublicProfile),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listPermissionSets(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      name?: string;
      namespacePrefix?: string;
      permissionSetType?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforcePermissionSetMetadata> = {};
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    if (query.name) {
      filter.$or = [
        { apiName: new RegExp(query.name, "i") },
        { label: new RegExp(query.name, "i") },
      ];
    }
    if (query.namespacePrefix) {
      filter.namespacePrefix = query.namespacePrefix;
    }
    if (query.permissionSetType) {
      filter.permissionSetType = query.permissionSetType;
    }

    const [records, total] = await Promise.all([
      SalesforcePermissionSetMetadata.find(filter)
        .sort({ apiName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforcePermissionSetMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      permissionSets: records.map(toPublicPermissionSet),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listPermissionSetGroups(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      name?: string;
      status?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforcePermissionSetGroupMetadata> = {};
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    if (query.name) {
      filter.$or = [
        { developerName: new RegExp(query.name, "i") },
        { label: new RegExp(query.name, "i") },
      ];
    }
    if (query.status) {
      filter.status = query.status;
    }

    const [records, total] = await Promise.all([
      SalesforcePermissionSetGroupMetadata.find(filter)
        .sort({ developerName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforcePermissionSetGroupMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      permissionSetGroups: records.map(toPublicPermissionSetGroup),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listObjectPermissions(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      parentKind?: "profile" | "permission_set";
      parentId?: string;
      objectApiName?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceObjectPermissionMetadata> = {};
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    applyParentFilter(filter, query);
    if (query.objectApiName) {
      filter.objectApiName = query.objectApiName;
    }

    const [records, total] = await Promise.all([
      SalesforceObjectPermissionMetadata.find(filter)
        .sort({ objectApiName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceObjectPermissionMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      objectPermissions: records.map(toPublicObjectPermission),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listFieldPermissions(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      parentKind?: "profile" | "permission_set";
      parentId?: string;
      objectApiName?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceFieldPermissionMetadata> = {};
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    applyParentFilter(filter, query);
    if (query.objectApiName) {
      filter.objectApiName = query.objectApiName;
    }

    const [records, total] = await Promise.all([
      SalesforceFieldPermissionMetadata.find(filter)
        .sort({ objectApiName: 1, fieldApiName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceFieldPermissionMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      fieldPermissions: records.map(toPublicFieldPermission),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listSystemPermissions(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      parentKind?: "profile" | "permission_set";
      parentId?: string;
      permissionApiName?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceSystemPermissionMetadata> = {
      enabled: true,
    };
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    applyParentFilter(filter, query);
    if (query.permissionApiName) {
      filter.permissionApiName = query.permissionApiName;
    }

    const [records, total] = await Promise.all([
      SalesforceSystemPermissionMetadata.find(filter)
        .sort({ permissionApiName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceSystemPermissionMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      systemPermissions: records.map(toPublicSystemPermission),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function listComponentAccess(
    userId: string,
    query: {
      workspaceId: string;
      snapshotId?: string;
      salesforceConnectionId?: string;
      parentKind?: "profile" | "permission_set";
      parentId?: string;
      componentType?: "apex_class" | "visualforce_page" | "lightning_component" | "other";
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof SalesforceComponentAccessMetadata> = {};
    applyWorkspaceSnapshotFilter(query.workspaceId, filter, query);
    applyParentFilter(filter, query);
    if (query.componentType) {
      filter.componentType = query.componentType;
    }

    const [records, total] = await Promise.all([
      SalesforceComponentAccessMetadata.find(filter)
        .sort({ componentApiName: 1 })
        .skip(skip)
        .limit(limit),
      SalesforceComponentAccessMetadata.countDocuments(filter),
    ]);

    return {
      disclaimer: SECURITY_METADATA_DISCLAIMER,
      componentAccess: records.map(toPublicComponentAccess),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  return {
    startSecurityExtraction,
    listProfiles,
    listPermissionSets,
    listPermissionSetGroups,
    listObjectPermissions,
    listFieldPermissions,
    listSystemPermissions,
    listComponentAccess,
  };
}