import type {
  ToolingFlowDefinitionEntityRecord,
  ToolingFlowDefinitionRecord,
} from "./salesforce-tooling.types.js";

const MAX_LABEL = 255;
const MAX_PROCESS_TYPE = 128;
const MAX_DEFINITION_ID = 255;

export function flowDefinitionStorageKey(definition: ToolingFlowDefinitionRecord): string {
  const durable = definition.DurableId?.trim();
  if (durable) {
    return durable.slice(0, MAX_DEFINITION_ID);
  }
  const api = definition.ApiName?.trim();
  if (api) {
    return api.slice(0, MAX_DEFINITION_ID);
  }
  return `unknown_flow_${definition.NamespacePrefix ?? "core"}`.slice(0, MAX_DEFINITION_ID);
}

export function sanitizeFlowString(
  value: string | null | undefined,
  maxLength: number,
  fallback: string,
): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    return fallback.slice(0, maxLength);
  }
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

export function sanitizeFlowDefinitionRecord(definition: ToolingFlowDefinitionRecord): {
  salesforceFlowDefinitionId: string;
  apiName: string;
  label: string;
  processType: string;
} {
  const salesforceFlowDefinitionId = flowDefinitionStorageKey(definition);
  const apiName = sanitizeFlowString(
    definition.ApiName,
    MAX_DEFINITION_ID,
    salesforceFlowDefinitionId,
  );
  const label = sanitizeFlowString(definition.Label, MAX_LABEL, apiName);
  const processType = sanitizeFlowString(
    definition.ProcessType,
    MAX_PROCESS_TYPE,
    "Unknown",
  );
  return { salesforceFlowDefinitionId, apiName, label, processType };
}

export function flowDefinitionLookupKey(
  namespacePrefix: string | null | undefined,
  developerName: string,
): string {
  return namespacePrefix ? `${namespacePrefix}__${developerName}` : developerName;
}

export function buildFlowDefinitionEntityIdMap(
  entities: ToolingFlowDefinitionEntityRecord[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const entity of entities) {
    map.set(
      flowDefinitionLookupKey(entity.NamespacePrefix, entity.DeveloperName),
      entity.Id,
    );
    map.set(entity.DeveloperName, entity.Id);
    map.set(entity.Id, entity.Id);
  }
  return map;
}

export function resolveFlowDefinitionEntityId(
  definition: ToolingFlowDefinitionRecord,
  definitionIdByKey: Map<string, string>,
): string | undefined {
  const candidates = [
    flowDefinitionLookupKey(definition.NamespacePrefix, definition.ApiName),
    definition.ApiName,
    definition.DurableId,
    flowDefinitionStorageKey(definition),
  ];
  for (const key of candidates) {
    const entityId = definitionIdByKey.get(key);
    if (entityId) {
      return entityId;
    }
  }
  return undefined;
}

export function isSalesforceRecordId(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }
  return /^[a-zA-Z0-9]{15,18}$/.test(value);
}

export function mergeRestQueryNextUrl(
  instanceRoot: string,
  nextRecordsUrl: string | undefined,
): string | undefined {
  if (!nextRecordsUrl) {
    return undefined;
  }
  if (nextRecordsUrl.startsWith("http")) {
    return nextRecordsUrl;
  }
  return `${instanceRoot}${nextRecordsUrl}`;
}