import type { Types } from "mongoose";
import { SalesforceMetadataSnapshot } from "../salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import type { SalesforceMetadataSnapshotKind } from "../salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../salesforce/metadata/models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "../salesforce/metadata/models/salesforce-field-metadata.model.js";
import { SalesforceRelationshipMetadata } from "../salesforce/metadata/models/salesforce-relationship-metadata.model.js";
import { SalesforceValidationRuleMetadata } from "../salesforce/metadata/models/salesforce-validation-rule-metadata.model.js";
import { SalesforceApexClassMetadata } from "../salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "../salesforce/metadata/models/salesforce-apex-trigger-metadata.model.js";
import { SalesforceFlowMetadata } from "../salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceLwcBundleMetadata } from "../salesforce/metadata/models/salesforce-lwc-bundle-metadata.model.js";
import { SalesforceProfileMetadata } from "../salesforce/metadata/models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "../salesforce/metadata/models/salesforce-permission-set-metadata.model.js";
import type { SalesforceComponentInventory } from "./technical-design.types.js";

const SNAPSHOT_KINDS: SalesforceMetadataSnapshotKind[] = [
  "object_metadata",
  "apex_metadata",
  "flow_metadata",
  "security_metadata",
  "lwc_metadata",
];

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function emptySalesforceComponentInventory(): SalesforceComponentInventory {
  return {
    objects: [],
    fields: [],
    relationships: [],
    apexClasses: [],
    apexTriggers: [],
    flows: [],
    lwcBundles: [],
    validationRules: [],
    permissionSets: [],
    profiles: [],
    coverageGaps: [...SNAPSHOT_KINDS],
    snapshotRefs: [],
  };
}

export async function buildSalesforceComponentInventory(input: {
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
}): Promise<SalesforceComponentInventory> {
  const snapshotRefs: SalesforceComponentInventory["snapshotRefs"] = [];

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
    apexClasses,
    apexTriggers,
    flows,
    lwcBundles,
    profiles,
    permissionSets,
  ] = await Promise.all([
    objectSnapshotId
      ? SalesforceObjectMetadata.find({ snapshotId: objectSnapshotId })
          .sort({ apiName: 1 })
          .limit(200)
          .select("apiName label custom")
          .lean()
      : [],
    objectSnapshotId
      ? SalesforceFieldMetadata.find({ snapshotId: objectSnapshotId })
          .sort({ objectApiName: 1, apiName: 1 })
          .limit(800)
          .select("objectApiName apiName dataType required")
          .lean()
      : [],
    objectSnapshotId
      ? SalesforceRelationshipMetadata.find({ snapshotId: objectSnapshotId })
          .limit(200)
          .select("sourceObject sourceField targetObject relationshipType")
          .lean()
      : [],
    objectSnapshotId
      ? SalesforceValidationRuleMetadata.find({ snapshotId: objectSnapshotId })
          .limit(200)
          .select("objectApiName apiName")
          .lean()
      : [],
    apexSnapshotId
      ? SalesforceApexClassMetadata.find({ snapshotId: apexSnapshotId })
          .sort({ name: 1 })
          .limit(200)
          .select("name")
          .lean()
      : [],
    apexSnapshotId
      ? SalesforceApexTriggerMetadata.find({ snapshotId: apexSnapshotId })
          .limit(200)
          .select("name relatedObject")
          .lean()
      : [],
    flowSnapshotId
      ? SalesforceFlowMetadata.find({ snapshotId: flowSnapshotId })
          .limit(200)
          .select("apiName processType triggerObject triggerType")
          .lean()
      : [],
    lwcSnapshotId
      ? SalesforceLwcBundleMetadata.find({ snapshotId: lwcSnapshotId })
          .limit(200)
          .select("developerName")
          .lean()
      : [],
    securitySnapshotId
      ? SalesforceProfileMetadata.find({ snapshotId: securitySnapshotId })
          .limit(80)
          .select("name")
          .lean()
      : [],
    securitySnapshotId
      ? SalesforcePermissionSetMetadata.find({ snapshotId: securitySnapshotId })
          .limit(120)
          .select("apiName label")
          .lean()
      : [],
  ]);

  return {
    objects: objects.map((item) => ({
      apiName: item.apiName,
      label: item.label,
      custom: item.custom,
    })),
    fields: fields.map((item) => ({
      objectApiName: item.objectApiName,
      apiName: item.apiName,
      dataType: item.dataType,
      required: item.required,
    })),
    relationships: relationships.map((item) => ({
      sourceObject: item.sourceObject,
      sourceField: item.sourceField,
      targetObject: item.targetObject,
      relationshipType: item.relationshipType,
    })),
    apexClasses: apexClasses.map((item) => ({ name: item.name })),
    apexTriggers: apexTriggers.map((item) => ({
      name: item.name,
      relatedObject: item.relatedObject,
    })),
    flows: flows.map((item) => ({
      apiName: item.apiName,
      processType: item.processType,
      triggerObject: item.triggerObject,
      triggerType: item.triggerType,
    })),
    lwcBundles: lwcBundles.map((item) => ({ developerName: item.developerName })),
    validationRules: validationRules.map((item) => ({
      objectApiName: item.objectApiName,
      apiName: item.apiName,
    })),
    permissionSets: permissionSets.map((item) => ({
      apiName: item.apiName,
      label: item.label,
    })),
    profiles: profiles.map((item) => ({ name: item.name })),
    coverageGaps: SNAPSHOT_KINDS.filter(
      (kind) => !snapshotRefs.some((item) => item.snapshotKind === kind),
    ),
    snapshotRefs,
  };
}

export function inventoryLookup(inventory: SalesforceComponentInventory) {
  const objects = new Map(
    inventory.objects.map((item) => [normalize(item.apiName), item]),
  );
  const fields = new Set(
    inventory.fields.map((item) => `${normalize(item.objectApiName)}.${normalize(item.apiName)}`),
  );
  const apexClasses = new Set(inventory.apexClasses.map((item) => normalize(item.name)));
  const apexTriggers = new Set(inventory.apexTriggers.map((item) => normalize(item.name)));
  const flows = new Map(inventory.flows.map((item) => [normalize(item.apiName), item]));
  const lwc = new Set(inventory.lwcBundles.map((item) => normalize(item.developerName)));
  const validationRules = new Set(
    inventory.validationRules.map(
      (item) => `${normalize(item.objectApiName)}.${normalize(item.apiName)}`,
    ),
  );
  const permissionSets = new Set(inventory.permissionSets.map((item) => normalize(item.apiName)));
  const profiles = new Set(inventory.profiles.map((item) => normalize(item.name)));

  return {
    hasAnyMetadata: inventory.snapshotRefs.length > 0,
    object: (apiName: string) => objects.get(normalize(apiName)),
    hasField: (objectApiName: string | undefined, apiName: string) =>
      objectApiName
        ? fields.has(`${normalize(objectApiName)}.${normalize(apiName)}`)
        : [...fields].some((key) => key.endsWith(`.${normalize(apiName)}`)),
    hasApexClass: (name: string) => apexClasses.has(normalize(name)),
    hasApexTrigger: (name: string) => apexTriggers.has(normalize(name)),
    flow: (apiName: string) => flows.get(normalize(apiName)),
    hasLwc: (name: string) => lwc.has(normalize(name)),
    hasValidationRule: (objectApiName: string | undefined, apiName: string) =>
      objectApiName
        ? validationRules.has(`${normalize(objectApiName)}.${normalize(apiName)}`)
        : [...validationRules].some((key) => key.endsWith(`.${normalize(apiName)}`)),
    hasPermissionSet: (apiName: string) => permissionSets.has(normalize(apiName)),
    hasProfile: (name: string) => profiles.has(normalize(name)),
  };
}

export function serializeInventoryForPrompt(
  inventory: SalesforceComponentInventory,
  maxChars: number,
): string {
  const payload: Record<string, unknown> = {
    coverageGaps: inventory.coverageGaps,
    snapshotCoverage: inventory.snapshotRefs.map((item) => ({
      kind: item.snapshotKind,
      version: item.version,
      status: item.status,
    })),
    objects: [...inventory.objects],
    fields: [...inventory.fields],
    relationships: [...inventory.relationships],
    apexClasses: [...inventory.apexClasses],
    apexTriggers: [...inventory.apexTriggers],
    flows: [...inventory.flows],
    lwcBundles: [...inventory.lwcBundles],
    validationRules: [...inventory.validationRules],
    permissionSets: [...inventory.permissionSets],
    profiles: [...inventory.profiles],
  };

  const shrinkableKeys = [
    "fields",
    "objects",
    "relationships",
    "apexClasses",
    "apexTriggers",
    "flows",
    "lwcBundles",
    "validationRules",
    "permissionSets",
    "profiles",
  ] as const;

  let serialized = JSON.stringify(payload);
  while (serialized.length > maxChars) {
    const key = shrinkableKeys.find((item) => {
      const value = payload[item];
      return Array.isArray(value) && value.length > 5;
    });
    if (!key) {
      payload.truncationWarning =
        "Inventory was reduced to stay within the model context budget. Use coverageGaps for missing domains.";
      serialized = JSON.stringify(payload);
      break;
    }
    const value = payload[key] as unknown[];
    payload[key] = value.slice(0, Math.max(5, Math.floor(value.length / 2)));
    payload.truncationWarning =
      "Inventory lists were reduced to stay within the model context budget. Existence must still be confirmed against extracted metadata only.";
    serialized = JSON.stringify(payload);
  }

  return serialized;
}
