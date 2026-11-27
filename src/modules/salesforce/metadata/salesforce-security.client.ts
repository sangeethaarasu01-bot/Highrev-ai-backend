import { AppError } from "../../../middleware/error-handler.js";
import { withExponentialBackoff } from "./retry.js";
import type {
  MetadataListItem,
  MetadataReadRecord,
  SecurityQueryResponse,
  ToolingFieldPermissionRecord,
  ToolingObjectPermissionRecord,
  ToolingPermissionSetGroupComponentRecord,
  ToolingPermissionSetGroupRecord,
  ToolingPermissionSetRecord,
  ToolingSetupEntityAccessRecord,
} from "./salesforce-security.types.js";
import { TOOLING_SYSTEM_PERMISSION_FIELDS } from "./security-metadata-parser.js";

const PERMISSION_SET_FIELDS = [
  "Id",
  "Name",
  "Label",
  "Description",
  "NamespacePrefix",
  "IsOwnedByProfile",
  "ProfileId",
  "Type",
  "LicenseId",
  "License.Name",
  ...TOOLING_SYSTEM_PERMISSION_FIELDS,
].join(",");

const PERMISSION_SET_SOQL = `SELECT ${PERMISSION_SET_FIELDS} FROM PermissionSet`;
const PERMISSION_SET_GROUP_SOQL =
  "SELECT Id,DeveloperName,MasterLabel,Description,NamespacePrefix,Status,MutingPermissionSetId,MutingPermissionSet.DeveloperName FROM PermissionSetGroup";
const PERMISSION_SET_GROUP_COMPONENT_SOQL =
  "SELECT Id,PermissionSetGroupId,PermissionSetId,PermissionSet.Name,PermissionSet.NamespacePrefix FROM PermissionSetGroupComponent";
const OBJECT_PERMISSION_SOQL =
  "SELECT Id,ParentId,SobjectType,PermissionsRead,PermissionsCreate,PermissionsEdit,PermissionsDelete,PermissionsViewAllRecords,PermissionsModifyAllRecords FROM ObjectPermissions";
const FIELD_PERMISSION_SOQL =
  "SELECT Id,ParentId,SobjectType,Field,PermissionsRead,PermissionsEdit FROM FieldPermissions";
const SETUP_ENTITY_ACCESS_SOQL =
  "SELECT Id,ParentId,SetupEntityId,SetupEntityType FROM SetupEntityAccess";

export type SalesforceSecurityClient = {
  queryAllPermissionSets(): Promise<ToolingPermissionSetRecord[]>;
  queryAllPermissionSetGroups(): Promise<ToolingPermissionSetGroupRecord[]>;
  queryAllPermissionSetGroupComponents(): Promise<ToolingPermissionSetGroupComponentRecord[]>;
  queryAllObjectPermissions(): Promise<ToolingObjectPermissionRecord[]>;
  queryAllFieldPermissions(): Promise<ToolingFieldPermissionRecord[]>;
  queryAllSetupEntityAccess(): Promise<ToolingSetupEntityAccessRecord[]>;
  listMetadata(types: string[]): Promise<MetadataListItem[]>;
  readMetadata(type: string, fullNames: string[]): Promise<MetadataReadRecord[]>;
};

export function createSalesforceSecurityClient(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
}): SalesforceSecurityClient {
  const baseDataUrl = `${input.instanceUrl.replace(/\/$/, "")}/services/data/v${input.apiVersion}`;
  const toolingQueryBase = `${baseDataUrl}/tooling/query`;
  const listMetadataUrl = `${baseDataUrl}/metadata/v${input.apiVersion}`;
  const readMetadataUrl = `${listMetadataUrl}/readMetadata`;

  async function requestJson<T>(
    url: string,
    init?: RequestInit,
  ): Promise<T> {
    return withExponentialBackoff(
      async () => {
        const response = await fetch(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            Accept: "application/json",
            ...(init?.headers ?? {}),
          },
        });
        const payload = (await response.json().catch(() => ({}))) as
          | T
          | { message?: string };
        if (!response.ok) {
          const message =
            typeof payload === "object" &&
            payload &&
            "message" in payload &&
            typeof payload.message === "string"
              ? payload.message
              : `Salesforce security API request failed (${response.status})`;
          throw new AppError(message, response.status);
        }
        return payload as T;
      },
      { maxAttempts: input.maxAttempts ?? 4 },
    );
  }

  async function collectTooling<T>(initialUrl: string): Promise<T[]> {
    const records: T[] = [];
    let url: string | undefined = initialUrl;
    while (url) {
      const page: SecurityQueryResponse<T> = await requestJson(url);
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
    async queryAllPermissionSets() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(PERMISSION_SET_SOQL)}`;
      return collectTooling<ToolingPermissionSetRecord>(initial);
    },

    async queryAllPermissionSetGroups() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(PERMISSION_SET_GROUP_SOQL)}`;
      return collectTooling<ToolingPermissionSetGroupRecord>(initial);
    },

    async queryAllPermissionSetGroupComponents() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(PERMISSION_SET_GROUP_COMPONENT_SOQL)}`;
      return collectTooling<ToolingPermissionSetGroupComponentRecord>(initial);
    },

    async queryAllObjectPermissions() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(OBJECT_PERMISSION_SOQL)}`;
      return collectTooling<ToolingObjectPermissionRecord>(initial);
    },

    async queryAllFieldPermissions() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(FIELD_PERMISSION_SOQL)}`;
      return collectTooling<ToolingFieldPermissionRecord>(initial);
    },

    async queryAllSetupEntityAccess() {
      const initial = `${toolingQueryBase}?q=${encodeURIComponent(SETUP_ENTITY_ACCESS_SOQL)}`;
      return collectTooling<ToolingSetupEntityAccessRecord>(initial);
    },

    async listMetadata(types) {
      const payload = await requestJson<{ result?: MetadataListItem[] } | MetadataListItem[]>(
        listMetadataUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            queries: types.map((type) => ({ type })),
          }),
        },
      );
      if (Array.isArray(payload)) {
        return payload;
      }
      return payload.result ?? [];
    },

    async readMetadata(type, fullNames) {
      if (fullNames.length === 0) {
        return [];
      }
      const payload = await requestJson<MetadataReadRecord[] | { records?: MetadataReadRecord[] }>(
        readMetadataUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, fullNames }),
        },
      );
      if (Array.isArray(payload)) {
        return payload;
      }
      return payload.records ?? [];
    },
  };
}