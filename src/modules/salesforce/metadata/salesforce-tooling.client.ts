import { AppError } from "../../../middleware/error-handler.js";
import { readSalesforceErrorMessage } from "./salesforce-api-errors.js";
import { withExponentialBackoff } from "./retry.js";
import type {
  ToolingApexClassRecord,
  ToolingApexTriggerRecord,
  ToolingFlowDefinitionEntityRecord,
  ToolingFlowDefinitionRecord,
  ToolingFlowVersionRecord,
  ToolingLwcBundleRecord,
  ToolingLwcResourceRecord,
  ToolingQueryResponse,
} from "./salesforce-tooling.types.js";

const APEX_CLASS_SOQL =
  "SELECT Id,Name,NamespacePrefix,ApiVersion,Status,LastModifiedDate,LastModifiedById,Body,LengthWithoutComments,IsValid FROM ApexClass";

const APEX_TRIGGER_SOQL =
  "SELECT Id,Name,TableEnumOrId,NamespacePrefix,ApiVersion,Status,LastModifiedDate,LastModifiedById,Body,LengthWithoutComments,UsageBeforeInsert,UsageAfterInsert,UsageBeforeUpdate,UsageAfterUpdate,UsageBeforeDelete,UsageAfterDelete,UsageAfterUndelete FROM ApexTrigger";

const DEFAULT_FLOW_DEFINITION_SOQL =
  "SELECT DurableId,ApiName,Label,Description,ProcessType,TriggerType,TriggerObjectOrEventLabel,NamespacePrefix,ActiveVersionId,LatestVersionId,IsActive,LastModifiedDate FROM FlowDefinitionView";

const FLOW_DEFINITION_ENTITY_SOQL =
  "SELECT Id,DeveloperName,NamespacePrefix,ActiveVersionId,LatestVersionId FROM FlowDefinition";

const DEFAULT_FLOW_VERSION_SOQL =
  "SELECT Id,DefinitionId,MasterLabel,VersionNumber,Status,Description,ProcessType,Metadata,RunInMode,CreatedDate,LastModifiedDate,LastModifiedById FROM Flow";

const LWC_BUNDLE_SOQL =
  "SELECT Id,DeveloperName,MasterLabel,NamespacePrefix,ApiVersion,IsExposed,LastModifiedDate FROM LightningComponentBundle";

const LWC_RESOURCE_SOQL =
  "SELECT Id,LightningComponentBundleId,FilePath,Format,Source FROM LightningComponentResource";

export type SalesforceToolingClient = {
  queryAllApexClasses(): Promise<ToolingApexClassRecord[]>;
  queryAllApexTriggers(): Promise<ToolingApexTriggerRecord[]>;
  queryAllFlowDefinitions(): Promise<ToolingFlowDefinitionRecord[]>;
  queryAllFlowDefinitionEntities(): Promise<ToolingFlowDefinitionEntityRecord[]>;
  queryAllFlowVersions(): Promise<ToolingFlowVersionRecord[]>;
  queryFlowVersionsByIds(ids: string[]): Promise<ToolingFlowVersionRecord[]>;
  queryFlowVersionById(id: string): Promise<ToolingFlowVersionRecord | null>;
  queryAllLwcBundles(): Promise<ToolingLwcBundleRecord[]>;
  queryAllLwcResources(): Promise<ToolingLwcResourceRecord[]>;
};

export function createSalesforceToolingClient(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
  flowDefinitionSoql?: string;
  flowVersionSoql?: string;
}): SalesforceToolingClient {
  const instanceRoot = input.instanceUrl.replace(/\/$/, "");
  const baseDataUrl = `${instanceRoot}/services/data/v${input.apiVersion}`;
  const restQueryBase = `${baseDataUrl}/query`;
  const toolingQueryBase = `${baseDataUrl}/tooling/query`;

  async function requestQuery<T>(url: string): Promise<ToolingQueryResponse<T>> {
    return withExponentialBackoff(
      async () => {
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            Accept: "application/json",
          },
        });

        const payload = (await response.json().catch(() => ({}))) as
          | ToolingQueryResponse<T>
          | { message?: string; errorCode?: string };

        if (!response.ok) {
          throw new AppError(
            readSalesforceErrorMessage(
              payload,
              `Salesforce Tooling API request failed (${response.status})`,
            ),
            response.status,
          );
        }

        return payload as ToolingQueryResponse<T>;
      },
      { maxAttempts: input.maxAttempts ?? 4 },
    );
  }

  const flowDefinitionSoql = input.flowDefinitionSoql ?? DEFAULT_FLOW_DEFINITION_SOQL;
  const flowVersionSoql = input.flowVersionSoql ?? DEFAULT_FLOW_VERSION_SOQL;

  async function collectAll<T>(initialUrl: string): Promise<T[]> {
    const records: T[] = [];
    let url: string | undefined = initialUrl;

    while (url) {
      const page: ToolingQueryResponse<T> = await requestQuery<T>(url);
      records.push(...page.records);
      const nextUrl = page.nextRecordsUrl;
      if (!nextUrl) {
        break;
      }
      url = nextUrl.startsWith("http")
        ? nextUrl
        : `${instanceRoot}${nextUrl}`;
    }

    return records;
  }

  async function queryFlowVersionsByIds(ids: string[]): Promise<ToolingFlowVersionRecord[]> {
    const unique = [...new Set(ids.filter((id) => id.length > 0))];
    if (unique.length === 0) {
      return [];
    }
    const results: ToolingFlowVersionRecord[] = [];
    const batchSize = 100;
    for (let offset = 0; offset < unique.length; offset += batchSize) {
      const batch = unique.slice(offset, offset + batchSize);
      const inClause = batch.map((id) => `'${id.replace(/'/g, "\\'")}'`).join(",");
      const selectFields = flowVersionSoql
        .replace(/^SELECT\s+/i, "")
        .replace(/\s+FROM\s+Flow\s*$/i, "");
      const soql = `SELECT ${selectFields} FROM Flow WHERE Id IN (${inClause})`;
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(soql)}`;
      results.push(...(await collectAll<ToolingFlowVersionRecord>(initial)));
    }
    return results;
  }

  return {
    async queryAllApexClasses() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(APEX_CLASS_SOQL)}`;
      return collectAll<ToolingApexClassRecord>(initial);
    },

    async queryAllApexTriggers() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(APEX_TRIGGER_SOQL)}`;
      return collectAll<ToolingApexTriggerRecord>(initial);
    },

    async queryAllFlowDefinitions() {
      const initial = `${restQueryBase}?q=${encodeURIComponent(flowDefinitionSoql)}`;
      return collectAll<ToolingFlowDefinitionRecord>(initial);
    },

    async queryAllFlowDefinitionEntities() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(FLOW_DEFINITION_ENTITY_SOQL)}`;
      return collectAll<ToolingFlowDefinitionEntityRecord>(initial);
    },

    async queryAllFlowVersions() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(flowVersionSoql)}`;
      return collectAll<ToolingFlowVersionRecord>(initial);
    },

    queryFlowVersionsByIds(ids: string[]) {
      return queryFlowVersionsByIds(ids);
    },

    async queryFlowVersionById(id: string) {
      const records = await queryFlowVersionsByIds([id]);
      return records[0] ?? null;
    },

    async queryAllLwcBundles() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(LWC_BUNDLE_SOQL)}`;
      return collectAll<ToolingLwcBundleRecord>(initial);
    },

    async queryAllLwcResources() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(LWC_RESOURCE_SOQL)}`;
      return collectAll<ToolingLwcResourceRecord>(initial);
    },
  };
}