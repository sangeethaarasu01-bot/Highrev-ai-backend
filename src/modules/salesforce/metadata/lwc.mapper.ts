import type { SalesforceLwcBundleMetadataDocument } from "./models/salesforce-lwc-bundle-metadata.model.js";
import type { SalesforceLwcResourceMetadataDocument } from "./models/salesforce-lwc-resource-metadata.model.js";

export function toPublicLwcBundle(record: SalesforceLwcBundleMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    salesforceConnectionId: record.salesforceConnectionId.toString(),
    extractionJobId: record.extractionJobId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforceId: record.salesforceId,
    developerName: record.developerName,
    masterLabel: record.masterLabel,
    namespacePrefix: record.namespacePrefix,
    apiVersion: record.apiVersion,
    isExposed: record.isExposed,
    lastModifiedDate: record.lastModifiedDate?.toISOString(),
    resourceCount: record.resourceCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicLwcResource(record: SalesforceLwcResourceMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    salesforceConnectionId: record.salesforceConnectionId.toString(),
    extractionJobId: record.extractionJobId.toString(),
    snapshotId: record.snapshotId.toString(),
    bundleSalesforceId: record.bundleSalesforceId,
    salesforceId: record.salesforceId,
    filePath: record.filePath,
    format: record.format,
    sourcePreview: record.sourcePreview,
    sourceLength: record.sourceLength,
    sourceTruncated: record.sourceTruncated,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}