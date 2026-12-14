import { afterEach, describe, expect, it, vi } from "vitest";
import { createSalesforceSecurityClient } from "../src/modules/salesforce/metadata/salesforce-security.client.js";

describe("Salesforce security client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("queries permission data via REST /query, not /tooling/query", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ totalSize: 0, done: true, records: [] }),
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createSalesforceSecurityClient({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "token",
      apiVersion: "59.0",
      maxAttempts: 1,
    });

    await client.queryAllObjectPermissions();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/services/data/v59.0/query?q="),
      expect.any(Object),
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("/tooling/query"),
      expect.any(Object),
    );
  });

  it("posts readMetadata to /services/data/v{version}/metadata/readMetadata", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [],
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createSalesforceSecurityClient({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "token",
      apiVersion: "62.0",
      maxAttempts: 1,
    });

    await client.readMetadata("Profile", ["Admin"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.my.salesforce.com/services/data/v62.0/metadata/readMetadata",
      expect.objectContaining({ method: "POST" }),
    );
  });
});