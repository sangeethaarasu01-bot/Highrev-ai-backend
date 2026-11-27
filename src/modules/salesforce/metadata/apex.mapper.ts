import type { SalesforceApexClassMetadataDocument } from "./models/salesforce-apex-class-metadata.model.js";
import type { SalesforceApexTriggerMetadataDocument } from "./models/salesforce-apex-trigger-metadata.model.js";

export function toPublicApexClass(record: SalesforceApexClassMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    salesforceConnectionId: record.salesforceConnectionId.toString(),
    extractionJobId: record.extractionJobId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforceId: record.salesforceId,
    name: record.name,
    namespacePrefix: record.namespacePrefix,
    apiVersion: record.apiVersion,
    status: record.status,
    lastModifiedDate: record.lastModifiedDate?.toISOString(),
    lastModifiedById: record.lastModifiedById,
    sourceCodeLength: record.sourceCodeLength,
    sourceCodeAvailable: record.sourceCodeAvailable,
    sourceCodeHash: record.sourceCodeHash,
    isValid: record.isValid,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicApexTrigger(record: SalesforceApexTriggerMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    salesforceConnectionId: record.salesforceConnectionId.toString(),
    extractionJobId: record.extractionJobId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforceId: record.salesforceId,
    name: record.name,
    relatedObject: record.relatedObject,
    namespacePrefix: record.namespacePrefix,
    apiVersion: record.apiVersion,
    status: record.status,
    lastModifiedDate: record.lastModifiedDate?.toISOString(),
    lastModifiedById: record.lastModifiedById,
    triggerEvents: record.triggerEvents,
    sourceCodeLength: record.sourceCodeLength,
    sourceCodeAvailable: record.sourceCodeAvailable,
    sourceCodeHash: record.sourceCodeHash,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}