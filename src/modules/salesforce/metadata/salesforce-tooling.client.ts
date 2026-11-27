import { AppError } from "../../../middleware/error-handler.js";
import { withExponentialBackoff } from "./retry.js";
import type {
  ToolingApexClassRecord,
  ToolingApexTriggerRecord,
  ToolingFlowDefinitionRecord,
  ToolingFlowVersionRecord,
  ToolingQueryResponse,
} from "./salesforce-tooling.types.js";

const APEX_CLASS_SOQL =
  "SELECT Id,Name,NamespacePrefix,ApiVersion,Status,LastModifiedDate,LastModifiedById,Body,LengthWithoutComments,IsValid FROM ApexClass";

const APEX_TRIGGER_SOQL =
  "SELECT Id,Name,TableEnumOrId,NamespacePrefix,ApiVersion,Status,LastModifiedDate,LastModifiedById,Body,LengthWithoutComments,UsageBeforeInsert,UsageAfterInsert,UsageBeforeUpdate,UsageAfterUpdate,UsageBeforeDelete,UsageAfterDelete,UsageAfterUndelete FROM ApexTrigger";

const FLOW_DEFINITION_SOQL =
  "SELECT DurableId,ApiName,Label,Description,ProcessType,TriggerType,TriggerObjectOrEventLabel,NamespacePrefix,ActiveVersionId,LatestVersionId,IsActive,LastModifiedDate,LastModifiedById FROM FlowDefinitionView";

const FLOW_VERSION_SOQL =
  "SELECT Id,DefinitionId,MasterLabel,ApiName,VersionNumber,Status,Description,ProcessType,Metadata,RunInMode,TriggerObjectOrEventId,TriggerType,CreatedDate,LastModifiedDate,LastModifiedById FROM Flow";

export type SalesforceToolingClient = {
  queryAllApexClasses(): Promise<ToolingApexClassRecord[]>;
  queryAllApexTriggers(): Promise<ToolingApexTriggerRecord[]>;
  queryAllFlowDefinitions(): Promise<ToolingFlowDefinitionRecord[]>;
  queryAllFlowVersions(): Promise<ToolingFlowVersionRecord[]>;
};

export function createSalesforceToolingClient(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
}): SalesforceToolingClient {
  const baseDataUrl = `${input.instanceUrl.replace(/\/$/, "")}/services/data/v${input.apiVersion}`;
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
          const message =
            "message" in payload && payload.message
              ? payload.message
              : `Salesforce Tooling API request failed (${response.status})`;
          throw new AppError(message, response.status);
        }

        return payload as ToolingQueryResponse<T>;
      },
      { maxAttempts: input.maxAttempts ?? 4 },
    );
  }

  async function collectAll<T>(initialUrl: string): Promise<T[]> {
    const records: T[] = [];
    let url: string | undefined = initialUrl;

    while (url) {
      const page: ToolingQueryResponse<T> = await requestQuery<T>(url);
      records.push(...page.records);
      if (!page.nextRecordsUrl) {
        break;
      }
      url = page.nextRecordsUrl.startsWith("http")
        ? page.nextRecordsUrl
        : `${input.instanceUrl.replace(/\/$/, "")}${page.nextRecordsUrl}`;
    }

    return records;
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
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(FLOW_DEFINITION_SOQL)}`;
      return collectAll<ToolingFlowDefinitionRecord>(initial);
    },

    async queryAllFlowVersions() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(FLOW_VERSION_SOQL)}`;
      return collectAll<ToolingFlowVersionRecord>(initial);
    },
  };
}