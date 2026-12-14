import type { MetadataExtractionJobDocument } from "./models/metadata-extraction-job.model.js";
import type { SalesforceMetadataSnapshotDocument } from "./models/salesforce-metadata-snapshot.model.js";
import type { SalesforceObjectMetadataDocument } from "./models/salesforce-object-metadata.model.js";
import type { SalesforceFieldMetadataDocument } from "./models/salesforce-field-metadata.model.js";
import type { SalesforceRelationshipMetadataDocument } from "./models/salesforce-relationship-metadata.model.js";
import type { SalesforceValidationRuleMetadataDocument } from "./models/salesforce-validation-rule-metadata.model.js";
import type { SalesforceRecordTypeMetadataDocument } from "./models/salesforce-record-type-metadata.model.js";
import type { SalesforcePageLayoutMetadataDocument } from "./models/salesforce-page-layout-metadata.model.js";

export function toPublicExtractionJob(job: MetadataExtractionJobDocument) {
  return {
    id: job._id.toString(),
    workspaceId: job.workspaceId.toString(),
    salesforceConnectionId: job.salesforceConnectionId.toString(),
    createdBy: job.createdBy.toString(),
    status: job.status,
    progressPercent: job.progressPercent,
    objectCount: job.objectCount,
    fieldCount: job.fieldCount,
    relationshipCount: job.relationshipCount,
    validationRuleCount: job.validationRuleCount,
    recordTypeCount: job.recordTypeCount,
    pageLayoutCount: job.pageLayoutCount,
    jobType: job.jobType,
    apexClassCount: job.apexClassCount,
    apexTriggerCount: job.apexTriggerCount,
    flowCount: job.flowCount,
    flowVersionCount: job.flowVersionCount,
    flowElementCount: job.flowElementCount,
    flowConnectionCount: job.flowConnectionCount,
    profileCount: job.profileCount,
    permissionSetCount: job.permissionSetCount,
    permissionSetGroupCount: job.permissionSetGroupCount,
    grantedObjectPermissionCount: job.grantedObjectPermissionCount,
    grantedFieldPermissionCount: job.grantedFieldPermissionCount,
    systemPermissionCount: job.systemPermissionCount,
    componentAccessCount: job.componentAccessCount,
    lwcBundleCount: job.lwcBundleCount,
    lwcResourceCount: job.lwcResourceCount,
    failedComponentCount: job.failedComponentCount,
    snapshotId: job.snapshotId?.toString(),
    errorMessage: job.errorMessage,
    errorCode: job.errorCode,
    retryCount: job.retryCount,
    maxRetries: job.maxRetries,
    partialFailure: job.partialFailure,
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    failedAt: job.failedAt?.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toPublicSnapshot(snapshot: SalesforceMetadataSnapshotDocument) {
  return {
    id: snapshot._id.toString(),
    workspaceId: snapshot.workspaceId.toString(),
    salesforceConnectionId: snapshot.salesforceConnectionId.toString(),
    extractionJobId: snapshot.extractionJobId.toString(),
    version: snapshot.version,
    status: snapshot.status,
    salesforceApiVersion: snapshot.salesforceApiVersion,
    objectCount: snapshot.objectCount,
    fieldCount: snapshot.fieldCount,
    relationshipCount: snapshot.relationshipCount,
    validationRuleCount: snapshot.validationRuleCount,
    recordTypeCount: snapshot.recordTypeCount,
    pageLayoutCount: snapshot.pageLayoutCount,
    snapshotKind: snapshot.snapshotKind,
    apexClassCount: snapshot.apexClassCount,
    apexTriggerCount: snapshot.apexTriggerCount,
    flowCount: snapshot.flowCount,
    flowVersionCount: snapshot.flowVersionCount,
    flowElementCount: snapshot.flowElementCount,
    flowConnectionCount: snapshot.flowConnectionCount,
    profileCount: snapshot.profileCount,
    permissionSetCount: snapshot.permissionSetCount,
    permissionSetGroupCount: snapshot.permissionSetGroupCount,
    grantedObjectPermissionCount: snapshot.grantedObjectPermissionCount,
    grantedFieldPermissionCount: snapshot.grantedFieldPermissionCount,
    systemPermissionCount: snapshot.systemPermissionCount,
    componentAccessCount: snapshot.componentAccessCount,
    lwcBundleCount: snapshot.lwcBundleCount,
    lwcResourceCount: snapshot.lwcResourceCount,
    failedComponentCount: snapshot.failedComponentCount,
    extractionCoverage: snapshot.extractionCoverage,
    startedAt: snapshot.startedAt.toISOString(),
    completedAt: snapshot.completedAt?.toISOString(),
    errorSummary: snapshot.errorSummary,
    createdAt: snapshot.createdAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString(),
  };
}

export function toPublicObjectMetadata(object: SalesforceObjectMetadataDocument) {
  return {
    id: object._id.toString(),
    workspaceId: object.workspaceId.toString(),
    salesforceConnectionId: object.salesforceConnectionId.toString(),
    extractionJobId: object.extractionJobId.toString(),
    snapshotId: object.snapshotId.toString(),
    apiName: object.apiName,
    label: object.label,
    pluralLabel: object.pluralLabel,
    keyPrefix: object.keyPrefix,
    custom: object.custom,
    queryable: object.queryable,
    searchable: object.searchable,
    createable: object.createable,
    updateable: object.updateable,
    deletable: object.deletable,
    retrieveable: object.retrieveable,
    createdAt: object.createdAt.toISOString(),
    updatedAt: object.updatedAt.toISOString(),
  };
}

export function toPublicFieldMetadata(field: SalesforceFieldMetadataDocument) {
  return {
    id: field._id.toString(),
    workspaceId: field.workspaceId.toString(),
    salesforceConnectionId: field.salesforceConnectionId.toString(),
    extractionJobId: field.extractionJobId.toString(),
    snapshotId: field.snapshotId.toString(),
    objectApiName: field.objectApiName,
    apiName: field.apiName,
    label: field.label,
    dataType: field.dataType,
    length: field.length,
    precision: field.precision,
    scale: field.scale,
    required: field.required,
    nullable: field.nullable,
    unique: field.unique,
    externalId: field.externalId,
    indexed: field.indexed,
    defaultValue: field.defaultValue,
    picklistValues: field.picklistValues,
    referenceTargets: field.referenceTargets,
    relationshipName: field.relationshipName,
    createdAt: field.createdAt.toISOString(),
    updatedAt: field.updatedAt.toISOString(),
  };
}

export function toPublicValidationRuleMetadata(
  record: SalesforceValidationRuleMetadataDocument,
) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    snapshotId: record.snapshotId.toString(),
    objectApiName: record.objectApiName,
    apiName: record.apiName,
    fullName: record.fullName,
    active: record.active,
    description: record.description,
    errorMessage: record.errorMessage,
    errorDisplayField: record.errorDisplayField,
    metadataXmlPreview: record.metadataXmlPreview,
    extractionStatus: record.extractionStatus,
    extractionError: record.extractionError,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicRecordTypeMetadata(record: SalesforceRecordTypeMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    snapshotId: record.snapshotId.toString(),
    objectApiName: record.objectApiName,
    apiName: record.apiName,
    fullName: record.fullName,
    label: record.label,
    active: record.active,
    description: record.description,
    metadataXmlPreview: record.metadataXmlPreview,
    extractionStatus: record.extractionStatus,
    extractionError: record.extractionError,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicPageLayoutMetadata(record: SalesforcePageLayoutMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    snapshotId: record.snapshotId.toString(),
    objectApiName: record.objectApiName,
    apiName: record.apiName,
    fullName: record.fullName,
    layoutType: record.layoutType,
    metadataXmlPreview: record.metadataXmlPreview,
    extractionStatus: record.extractionStatus,
    extractionError: record.extractionError,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicRelationshipMetadata(
  relationship: SalesforceRelationshipMetadataDocument,
) {
  return {
    id: relationship._id.toString(),
    workspaceId: relationship.workspaceId.toString(),
    salesforceConnectionId: relationship.salesforceConnectionId.toString(),
    extractionJobId: relationship.extractionJobId.toString(),
    snapshotId: relationship.snapshotId.toString(),
    sourceObject: relationship.sourceObject,
    sourceField: relationship.sourceField,
    targetObject: relationship.targetObject,
    relationshipType: relationship.relationshipType,
    relationshipName: relationship.relationshipName,
    referenceTargets: relationship.referenceTargets,
    childObject: relationship.childObject,
    childField: relationship.childField,
    cascadeDelete: relationship.cascadeDelete,
    createdAt: relationship.createdAt.toISOString(),
    updatedAt: relationship.updatedAt.toISOString(),
  };
}