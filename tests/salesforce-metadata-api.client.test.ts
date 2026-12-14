import { afterEach, describe, expect, it, vi } from "vitest";
import { createSalesforceMetadataApiClient } from "../src/modules/salesforce/metadata/salesforce-metadata-api.client.js";

describe("Salesforce Metadata API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts listMetadata to /services/data/v{version}/metadata/ (not /metadata/v{version})", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      json: async () => ({ result: [] }),
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createSalesforceMetadataApiClient({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "token",
      apiVersion: "59.0",
      maxAttempts: 1,
    });

    await client.listMetadata(["ValidationRule"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.my.salesforce.com/services/data/v59.0/metadata/",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("posts readMetadata to /services/data/v{version}/metadata/readMetadata", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [],
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createSalesforceMetadataApiClient({
      instanceUrl: "https://example.my.salesforce.com/",
      accessToken: "token",
      apiVersion: "62.0",
      maxAttempts: 1,
    });

    await client.readMetadata("ValidationRule", ["Account.Require_Phone"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.my.salesforce.com/services/data/v62.0/metadata/readMetadata",
      expect.objectContaining({ method: "POST" }),
    );
  });
});