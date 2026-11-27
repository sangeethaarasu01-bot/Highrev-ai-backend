import { AppError } from "../../../middleware/error-handler.js";
import type {
  SfGlobalDescribeResponse,
  SfObjectDescribeResponse,
} from "./salesforce-rest.types.js";
import { withExponentialBackoff } from "./retry.js";

export type SalesforceRestClient = {
  globalDescribe(): Promise<SfGlobalDescribeResponse>;
  describeObject(objectApiName: string): Promise<SfObjectDescribeResponse>;
};

export type SalesforceRestClientOptions = {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
};

export function createSalesforceRestClient(
  options: SalesforceRestClientOptions,
): SalesforceRestClient {
  const dataBaseUrl = `${options.instanceUrl.replace(/\/$/, "")}/services/data/v${options.apiVersion}`;

  async function authorizedFetch(path: string, init?: RequestInit): Promise<Response> {
    return withExponentialBackoff(
      async () => {
        const response = await fetch(`${dataBaseUrl}${path}`, {
          ...init,
          headers: {
            Authorization: `Bearer ${options.accessToken}`,
            Accept: "application/json",
            ...(init?.headers ?? {}),
          },
        });

        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as
            | { message?: string; errorCode?: string }
            | Array<{ message?: string; errorCode?: string }>;

          const message = Array.isArray(payload)
            ? payload[0]?.message
            : payload.message;

          throw new AppError(
            message ?? `Salesforce API request failed (${response.status})`,
            response.status,
            {
              details: {
                errorCode: Array.isArray(payload)
                  ? payload[0]?.errorCode
                  : payload.errorCode,
              },
            },
          );
        }
        return response;
      },
      { maxAttempts: options.maxAttempts ?? 4 },
    );
  }

  return {
    async globalDescribe() {
      const response = await authorizedFetch("/sobjects");
      return (await response.json()) as SfGlobalDescribeResponse;
    },

    async describeObject(objectApiName: string) {
      const encoded = encodeURIComponent(objectApiName);
      const response = await authorizedFetch(`/sobjects/${encoded}/describe`);
      return (await response.json()) as SfObjectDescribeResponse;
    },
  };
}