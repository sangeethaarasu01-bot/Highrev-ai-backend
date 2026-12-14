import type { Types } from "mongoose";
import { SalesforceMetadataSnapshot } from "../salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../salesforce/metadata/models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "../salesforce/metadata/models/salesforce-field-metadata.model.js";
import { SalesforceRelationshipMetadata } from "../salesforce/metadata/models/salesforce-relationship-metadata.model.js";
import { SalesforceValidationRuleMetadata } from "../salesforce/metadata/models/salesforce-validation-rule-metadata.model.js";
import { SalesforcePageLayoutMetadata } from "../salesforce/metadata/models/salesforce-page-layout-metadata.model.js";
import { SalesforceApexClassMetadata } from "../salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "../salesforce/metadata/models/salesforce-apex-trigger-metadata.model.js";
import { SalesforceFlowMetadata } from "../salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceLwcBundleMetadata } from "../salesforce/metadata/models/salesforce-lwc-bundle-metadata.model.js";
import { SalesforceProfileMetadata } from "../salesforce/metadata/models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "../salesforce/metadata/models/salesforce-permission-set-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "../salesforce/metadata/models/salesforce-object-permission-metadata.model.js";
import type { SalesforceMetadataSnapshotKind } from "../salesforce/metadata/models/salesforce-metadata-snapshot.model.js";

const SNAPSHOT_KINDS: SalesforceMetadataSnapshotKind[] = [
  "object_metadata",
  "apex_metadata",
  "flow_metadata",
  "security_metadata",
  "lwc_metadata",
];

export type MetadataSnapshotRef = {
  snapshotKind: string;
  snapshotId: Types.ObjectId;
  version: number;
  status: string;
};

export async function buildOrganizationMetadataContext(input: {
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  maxChars: number;
}): Promise<{ context: Record<string, unknown>; snapshotRefs: MetadataSnapshotRef[] }> {
  const snapshotRefs: MetadataSnapshotRef[] = [];

  for (const kind of SNAPSHOT_KINDS) {
    const latest = await SalesforceMetadataSnapshot.findOne({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      snapshotKind: kind,
      status: { $in: ["completed", "failed_partial"] },
    })
      .sort({ version: -1 })
      .select("_id version status snapshotKind");

    if (latest) {
      snapshotRefs.push({
        snapshotKind: latest.snapshotKind,
        snapshotId: latest._id,
        version: latest.version,
        status: latest.status,
      });
    }
  }

  const snapshotIdByKind = new Map(
    snapshotRefs.map((item) => [item.snapshotKind, item.snapshotId]),
  );

  const objectSnapshotId = snapshotIdByKind.get("object_metadata");
  const apexSnapshotId = snapshotIdByKind.get("apex_metadata");
  const flowSnapshotId = snapshotIdByKind.get("flow_metadata");
  const securitySnapshotId = snapshotIdByKind.get("security_metadata");
  const lwcSnapshotId = snapshotIdByKind.get("lwc_metadata");

  const [
    objects,
    fields,
    relationships,
    validationRules,
    layouts,
    apexClasses,
    apexTriggers,
    flows,
    lwcBundles,
    profiles,
    permissionSets,
    dangerousObjectPermissions,
  ] = await Promise.all([
    objectSnapshotId
      ? SalesforceObjectMetadata.find({ snapshotId: objectSnapshotId })
          .sort({ apiName: 1 })
          .limit(80)
          .select("apiName label custom queryable createable updateable deletable")
          .lean()
      : [],
    objectSnapshotId
      ? SalesforceFieldMetadata.find({ snapshotId: objectSnapshotId })
          .sort({ apiName: 1 })
          .limit(120)
          .select("objectApiName apiName label dataType required unique externalId")
          .lean()
      : [],
    objectSnapshotId
      ? SalesforceRelationshipMetadata.find({ snapshotId: objectSnapshotId })
          .limit(80)
          .select(
            "sourceObject sourceField targetObject relationshipName relationshipType cascadeDelete",
          )
          .lean()
      : [],
    objectSnapshotId
      ? SalesforceValidationRuleMetadata.find({ snapshotId: objectSnapshotId })
          .limit(40)
          .select("objectApiName apiName active errorMessage")
          .lean()
      : [],
    objectSnapshotId
      ? SalesforcePageLayoutMetadata.find({ snapshotId: objectSnapshotId })
          .limit(40)
          .select("objectApiName apiName layoutType")
          .lean()
      : [],
    apexSnapshotId
      ? SalesforceApexClassMetadata.find({ snapshotId: apexSnapshotId })
          .sort({ name: 1 })
          .limit(60)
          .select("name namespacePrefix apiVersion status isValid sourceCodeLength sourceCodeAvailable")
          .lean()
      : [],
    apexSnapshotId
      ? SalesforceApexTriggerMetadata.find({ snapshotId: apexSnapshotId })
          .limit(40)
          .select("name relatedObject status apiVersion triggerEvents")
          .lean()
      : [],
    flowSnapshotId
      ? SalesforceFlowMetadata.find({ snapshotId: flowSnapshotId })
          .limit(50)
          .select(
            "apiName processType status triggerObject triggerType invokedApexClasses subflowReferences referencedObjects",
          )
          .lean()
      : [],
    lwcSnapshotId
      ? SalesforceLwcBundleMetadata.find({ snapshotId: lwcSnapshotId })
          .limit(50)
          .select("developerName masterLabel apiVersion isExposed namespacePrefix")
          .lean()
      : [],
    securitySnapshotId
      ? SalesforceProfileMetadata.find({ snapshotId: securitySnapshotId })
          .limit(30)
          .select("name label userLicense")
          .lean()
      : [],
    securitySnapshotId
      ? SalesforcePermissionSetMetadata.find({ snapshotId: securitySnapshotId })
          .limit(40)
          .select("apiName label permissionSetType namespacePrefix")
          .lean()
      : [],
    securitySnapshotId
      ? SalesforceObjectPermissionMetadata.find({
          snapshotId: securitySnapshotId,
          $or: [
            { canModifyAllRecords: true },
            { canViewAllRecords: true },
            { canDelete: true },
          ],
        })
          .limit(60)
          .select(
            "parentKind objectApiName canRead canCreate canEdit canDelete canViewAllRecords canModifyAllRecords",
          )
          .lean()
      : [],
  ]);

  const context: Record<string, unknown> = {
    snapshotCoverage: snapshotRefs.map((item) => ({
      kind: item.snapshotKind,
      version: item.version,
      status: item.status,
    })),
    coverageGaps: SNAPSHOT_KINDS.filter(
      (kind) => !snapshotRefs.some((item) => item.snapshotKind === kind),
    ),
    counts: {
      objects: objects.length,
      fieldsSampled: fields.length,
      relationshipsSampled: relationships.length,
      validationRulesSampled: validationRules.length,
      pageLayoutsSampled: layouts.length,
      apexClassesSampled: apexClasses.length,
      apexTriggersSampled: apexTriggers.length,
      flowsSampled: flows.length,
      lwcBundlesSampled: lwcBundles.length,
      profilesSampled: profiles.length,
      permissionSetsSampled: permissionSets.length,
      elevatedObjectPermissionsSampled: dangerousObjectPermissions.length,
    },
    objects,
    fields,
    relationships,
    validationRules,
    pageLayouts: layouts,
    apexClasses,
    apexTriggers,
    flows,
    lwcBundles,
    security: {
      profiles,
      permissionSets,
      elevatedObjectPermissions: dangerousObjectPermissions,
    },
  };

  let serialized = JSON.stringify(context);
  while (serialized.length > input.maxChars) {
    const fieldsArr = context.fields as unknown[];
    if (fieldsArr.length > 20) {
      fieldsArr.splice(20);
    } else if ((context.objects as unknown[]).length > 20) {
      (context.objects as unknown[]).splice(20);
    } else {
      break;
    }
    serialized = JSON.stringify(context);
  }

  if (serialized.length > input.maxChars) {
    context.truncationWarning = `Context truncated to ${input.maxChars} characters for model input.`;
    serialized = serialized.slice(0, input.maxChars);
    return { context: JSON.parse(serialized) as Record<string, unknown>, snapshotRefs };
  }

  return { context, snapshotRefs };
}