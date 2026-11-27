import type { SalesforceFlowMetadataDocument } from "./models/salesforce-flow-metadata.model.js";
import type { SalesforceFlowVersionMetadataDocument } from "./models/salesforce-flow-version-metadata.model.js";
import type { SalesforceFlowElementMetadataDocument } from "./models/salesforce-flow-element-metadata.model.js";
import type { SalesforceFlowConnectionMetadataDocument } from "./models/salesforce-flow-connection-metadata.model.js";

export function toPublicFlow(record: SalesforceFlowMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    salesforceConnectionId: record.salesforceConnectionId.toString(),
    extractionJobId: record.extractionJobId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforceFlowDefinitionId: record.salesforceFlowDefinitionId,
    apiName: record.apiName,
    label: record.label,
    description: record.description,
    processType: record.processType,
    status: record.status,
    namespacePrefix: record.namespacePrefix,
    activeVersionNumber: record.activeVersionNumber,
    latestVersionNumber: record.latestVersionNumber,
    salesforceActiveVersionId: record.salesforceActiveVersionId,
    salesforceLatestVersionId: record.salesforceLatestVersionId,
    apiVersion: record.apiVersion,
    createdDate: record.createdDate?.toISOString(),
    lastModifiedDate: record.lastModifiedDate?.toISOString(),
    lastModifiedById: record.lastModifiedById,
    triggerObject: record.triggerObject,
    triggerType: record.triggerType,
    triggerEvents: record.triggerEvents,
    entryCondition: record.entryCondition,
    executionOrder: record.executionOrder,
    scheduledPaths: record.scheduledPaths,
    runMode: record.runMode,
    referencedObjects: record.referencedObjects,
    referencedFields: record.referencedFields,
    invokedApexClasses: record.invokedApexClasses,
    subflowReferences: record.subflowReferences,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicFlowVersion(record: SalesforceFlowVersionMetadataDocument) {
  return {
    id: record._id.toString(),
    flowMetadataId: record.flowMetadataId.toString(),
    salesforceFlowId: record.salesforceFlowId,
    salesforceFlowDefinitionId: record.salesforceFlowDefinitionId,
    versionNumber: record.versionNumber,
    status: record.status,
    processType: record.processType,
    description: record.description,
    runMode: record.runMode,
    triggerObject: record.triggerObject,
    triggerType: record.triggerType,
    triggerEvents: record.triggerEvents,
    entryCondition: record.entryCondition,
    executionOrder: record.executionOrder,
    scheduledPaths: record.scheduledPaths,
    apiVersion: record.apiVersion,
    createdDate: record.createdDate?.toISOString(),
    lastModifiedDate: record.lastModifiedDate?.toISOString(),
    lastModifiedById: record.lastModifiedById,
    metadataFormat: record.metadataFormat,
    metadataLength: record.metadataLength,
    metadataAvailable: record.metadataAvailable,
    metadataHash: record.metadataHash,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicFlowElement(record: SalesforceFlowElementMetadataDocument) {
  return {
    id: record._id.toString(),
    flowMetadataId: record.flowMetadataId.toString(),
    flowVersionMetadataId: record.flowVersionMetadataId.toString(),
    salesforceFlowId: record.salesforceFlowId,
    developerName: record.developerName,
    label: record.label,
    elementType: record.elementType,
    attributes: record.attributes,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicFlowConnection(record: SalesforceFlowConnectionMetadataDocument) {
  return {
    id: record._id.toString(),
    flowMetadataId: record.flowMetadataId.toString(),
    flowVersionMetadataId: record.flowVersionMetadataId.toString(),
    salesforceFlowId: record.salesforceFlowId,
    sourceDeveloperName: record.sourceDeveloperName,
    targetDeveloperName: record.targetDeveloperName,
    connectorType: record.connectorType,
    outcomeName: record.outcomeName,
    isDefaultPath: record.isDefaultPath,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}