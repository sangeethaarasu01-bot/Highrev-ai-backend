import type { SalesforceProfileMetadataDocument } from "./models/salesforce-profile-metadata.model.js";
import type { SalesforcePermissionSetMetadataDocument } from "./models/salesforce-permission-set-metadata.model.js";
import type { SalesforcePermissionSetGroupMetadataDocument } from "./models/salesforce-permission-set-group-metadata.model.js";
import type { SalesforceObjectPermissionMetadataDocument } from "./models/salesforce-object-permission-metadata.model.js";
import type { SalesforceFieldPermissionMetadataDocument } from "./models/salesforce-field-permission-metadata.model.js";
import type { SalesforceSystemPermissionMetadataDocument } from "./models/salesforce-system-permission-metadata.model.js";
import type { SalesforceComponentAccessMetadataDocument } from "./models/salesforce-component-access-metadata.model.js";

export const SECURITY_METADATA_DISCLAIMER =
  "Extracted Profile and Permission Set metadata describe configured permissions only. This is not a user's effective access.";

export function toPublicProfile(record: SalesforceProfileMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforceProfileId: record.salesforceProfileId,
    salesforcePermissionSetId: record.salesforcePermissionSetId,
    name: record.name,
    label: record.label,
    description: record.description,
    userLicense: record.userLicense,
    loginHours: record.loginHours,
    loginIpRanges: record.loginIpRanges,
    tabVisibilities: record.tabVisibilities,
    applicationVisibilities: record.applicationVisibilities,
    apexClassAccesses: record.apexClassAccesses,
    pageAccesses: record.pageAccesses,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicPermissionSet(record: SalesforcePermissionSetMetadataDocument) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforcePermissionSetId: record.salesforcePermissionSetId,
    apiName: record.apiName,
    label: record.label,
    description: record.description,
    namespacePrefix: record.namespacePrefix,
    userLicense: record.userLicense,
    permissionSetType: record.permissionSetType,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicPermissionSetGroup(
  record: SalesforcePermissionSetGroupMetadataDocument,
) {
  return {
    id: record._id.toString(),
    workspaceId: record.workspaceId.toString(),
    snapshotId: record.snapshotId.toString(),
    salesforcePermissionSetGroupId: record.salesforcePermissionSetGroupId,
    developerName: record.developerName,
    label: record.label,
    description: record.description,
    namespacePrefix: record.namespacePrefix,
    status: record.status,
    includedPermissionSetApiNames: record.includedPermissionSetApiNames,
    mutingPermissionSetApiName: record.mutingPermissionSetApiName,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicObjectPermission(
  record: SalesforceObjectPermissionMetadataDocument,
) {
  return {
    id: record._id.toString(),
    snapshotId: record.snapshotId.toString(),
    parentKind: record.parentKind,
    parentSalesforcePermissionSetId: record.parentSalesforcePermissionSetId,
    profileMetadataId: record.profileMetadataId?.toString(),
    permissionSetMetadataId: record.permissionSetMetadataId?.toString(),
    objectApiName: record.objectApiName,
    canRead: record.canRead,
    canCreate: record.canCreate,
    canEdit: record.canEdit,
    canDelete: record.canDelete,
    canViewAllRecords: record.canViewAllRecords,
    canModifyAllRecords: record.canModifyAllRecords,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicFieldPermission(record: SalesforceFieldPermissionMetadataDocument) {
  return {
    id: record._id.toString(),
    snapshotId: record.snapshotId.toString(),
    parentKind: record.parentKind,
    parentSalesforcePermissionSetId: record.parentSalesforcePermissionSetId,
    profileMetadataId: record.profileMetadataId?.toString(),
    permissionSetMetadataId: record.permissionSetMetadataId?.toString(),
    objectApiName: record.objectApiName,
    fieldApiName: record.fieldApiName,
    readable: record.readable,
    editable: record.editable,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicSystemPermission(
  record: SalesforceSystemPermissionMetadataDocument,
) {
  return {
    id: record._id.toString(),
    snapshotId: record.snapshotId.toString(),
    parentKind: record.parentKind,
    parentSalesforcePermissionSetId: record.parentSalesforcePermissionSetId,
    profileMetadataId: record.profileMetadataId?.toString(),
    permissionSetMetadataId: record.permissionSetMetadataId?.toString(),
    permissionApiName: record.permissionApiName,
    enabled: record.enabled,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicComponentAccess(record: SalesforceComponentAccessMetadataDocument) {
  return {
    id: record._id.toString(),
    snapshotId: record.snapshotId.toString(),
    parentKind: record.parentKind,
    parentSalesforcePermissionSetId: record.parentSalesforcePermissionSetId,
    profileMetadataId: record.profileMetadataId?.toString(),
    permissionSetMetadataId: record.permissionSetMetadataId?.toString(),
    componentType: record.componentType,
    componentSalesforceId: record.componentSalesforceId,
    componentApiName: record.componentApiName,
    namespacePrefix: record.namespacePrefix,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}