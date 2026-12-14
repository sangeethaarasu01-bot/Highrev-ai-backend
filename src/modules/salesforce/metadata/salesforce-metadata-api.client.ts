import { AppError } from "../../../middleware/error-handler.js";
import { withExponentialBackoff } from "./retry.js";
import type { MetadataListItem, MetadataReadRecord } from "./salesforce-security.types.js";

export type MetadataFlowReadRecord = {
  fullName: string;
  content: string;
  fileName?: string;
  type?: string;
};

export type SalesforceMetadataApiClient = {
  listMetadata(types: string[]): Promise<MetadataListItem[]>;
  readMetadata(type: string, fullNames: string[]): Promise<MetadataReadRecord[]>;
  readFlowMetadata(fullNames: string[]): Promise<MetadataFlowReadRecord[]>;
};

export function createSalesforceMetadataApiClient(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
}): SalesforceMetadataApiClient {
  const baseDataUrl = `${input.instanceUrl.replace(/\/$/, "")}/services/data/v${input.apiVersion}`;
  const listMetadataUrl = `${baseDataUrl}/metadata/`;
  const readMetadataUrl = `${baseDataUrl}/metadata/readMetadata`;

  async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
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
              : `Salesforce Metadata API request failed (${response.status})`;
          throw new AppError(message, response.status);
        }

        return payload as T;
      },
      { maxAttempts: input.maxAttempts ?? 4 },
    );
  }

  return {
    async listMetadata(types) {
      if (types.length === 0) {
        return [];
      }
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

    async readFlowMetadata(fullNames) {
      if (fullNames.length === 0) {
        return [];
      }

      const payload = await requestJson<MetadataFlowReadRecord[] | { records?: MetadataFlowReadRecord[] }>(
        readMetadataUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "Flow",
            fullNames,
          }),
        },
      );

      if (Array.isArray(payload)) {
        return payload;
      }
      if (payload && Array.isArray(payload.records)) {
        return payload.records;
      }
      return [];
    },
  };
}