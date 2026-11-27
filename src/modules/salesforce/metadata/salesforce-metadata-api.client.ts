import { AppError } from "../../../middleware/error-handler.js";
import { withExponentialBackoff } from "./retry.js";

export type MetadataFlowReadRecord = {
  fullName: string;
  content: string;
  fileName?: string;
  type?: string;
};

export type SalesforceMetadataApiClient = {
  readFlowMetadata(fullNames: string[]): Promise<MetadataFlowReadRecord[]>;
};

export function createSalesforceMetadataApiClient(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
}): SalesforceMetadataApiClient {
  const metadataUrl = `${input.instanceUrl.replace(/\/$/, "")}/services/data/v${input.apiVersion}/metadata/v${input.apiVersion}/readMetadata`;

  async function requestRead<T>(body: unknown): Promise<T> {
    return withExponentialBackoff(
      async () => {
        const response = await fetch(metadataUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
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
    async readFlowMetadata(fullNames) {
      if (fullNames.length === 0) {
        return [];
      }

      const payload = await requestRead<MetadataFlowReadRecord[] | { records?: MetadataFlowReadRecord[] }>({
        type: "Flow",
        fullNames,
      });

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