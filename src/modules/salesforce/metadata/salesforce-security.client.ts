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
import { readSalesforceErrorMessage } from "./salesforce-api-errors.js";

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
  "SELECT Id,DeveloperName,MasterLabel,Description,NamespacePrefix,Status FROM PermissionSetGroup";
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
  permissionSetSoql?: string;
  permissionSetGroupSoql?: string;
}): SalesforceSecurityClient {
  const permissionSetSoql = input.permissionSetSoql ?? PERMISSION_SET_SOQL;
  const permissionSetGroupSoql =
    input.permissionSetGroupSoql ?? PERMISSION_SET_GROUP_SOQL;
  const baseDataUrl = `${input.instanceUrl.replace(/\/$/, "")}/services/data/v${input.apiVersion}`;
  /** Standard REST SOQL — required for ObjectPermissions, FieldPermissions, SetupEntityAccess, etc. */
  const restQueryBase = `${baseDataUrl}/query`;
  const listMetadataUrl = `${baseDataUrl}/metadata/`;
  const readMetadataUrl = `${baseDataUrl}/metadata/readMetadata`;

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
          throw new AppError(
            readSalesforceErrorMessage(
              payload,
              `Salesforce security API request failed (${response.status})`,
            ),
            response.status,
          );
        }
        return payload as T;
      },
      { maxAttempts: input.maxAttempts ?? 4 },
    );
  }

  async function collectSoql<T>(initialUrl: string): Promise<T[]> {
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
      const initial = `${restQueryBase}?q=${encodeURIComponent(permissionSetSoql)}`;
      return collectSoql<ToolingPermissionSetRecord>(initial);
    },

    async queryAllPermissionSetGroups() {
      const initial = `${restQueryBase}?q=${encodeURIComponent(permissionSetGroupSoql)}`;
      return collectSoql<ToolingPermissionSetGroupRecord>(initial);
    },

    async queryAllPermissionSetGroupComponents() {
      const initial = `${restQueryBase}?q=${encodeURIComponent(PERMISSION_SET_GROUP_COMPONENT_SOQL)}`;
      return collectSoql<ToolingPermissionSetGroupComponentRecord>(initial);
    },

    async queryAllObjectPermissions() {
      const initial = `${restQueryBase}?q=${encodeURIComponent(OBJECT_PERMISSION_SOQL)}`;
      return collectSoql<ToolingObjectPermissionRecord>(initial);
    },

    async queryAllFieldPermissions() {
      const initial = `${restQueryBase}?q=${encodeURIComponent(FIELD_PERMISSION_SOQL)}`;
      return collectSoql<ToolingFieldPermissionRecord>(initial);
    },

    async queryAllSetupEntityAccess() {
      const initial = `${restQueryBase}?q=${encodeURIComponent(SETUP_ENTITY_ACCESS_SOQL)}`;
      return collectSoql<ToolingSetupEntityAccessRecord>(initial);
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