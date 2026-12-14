import { afterEach, describe, expect, it, vi } from "vitest";
import { createSalesforceToolingClient } from "../src/modules/salesforce/metadata/salesforce-tooling.client.js";

describe("Salesforce Tooling client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("queries FlowDefinitionView via REST /query", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ totalSize: 0, done: true, records: [] }),
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createSalesforceToolingClient({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "token",
      apiVersion: "59.0",
      maxAttempts: 1,
    });

    await client.queryAllFlowDefinitions();

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain("/services/data/v59.0/query?q=");
    expect(url).toContain("FlowDefinitionView");
    expect(url).not.toContain("/tooling/query");
  });

  it("queries Flow versions via Tooling /tooling/query without ApiName field", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ totalSize: 0, done: true, records: [] }),
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createSalesforceToolingClient({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "token",
      apiVersion: "59.0",
      maxAttempts: 1,
    });

    await client.queryAllFlowVersions();

    const url = decodeURIComponent(String(fetchMock.mock.calls[0]?.[0]));
    expect(url).toContain("/tooling/query?q=");
    expect(url).toMatch(/FROM Flow/i);
    expect(url).not.toContain("ApiName");
  });
});