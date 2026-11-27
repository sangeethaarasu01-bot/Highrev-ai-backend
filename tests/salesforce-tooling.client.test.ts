import { afterEach, describe, expect, it, vi } from "vitest";
import { createSalesforceToolingClient } from "../src/modules/salesforce/metadata/salesforce-tooling.client.js";

describe("Salesforce Tooling client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("follows nextRecordsUrl pagination for ApexClass queries", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("OFFSET+0") || url.includes("q=SELECT")) {
        return new Response(
          JSON.stringify({
            totalSize: 2,
            done: false,
            nextRecordsUrl: "/services/data/v59.0/tooling/query/01gPAGE2",
            records: [{ Id: "01p1", Name: "A", ApiVersion: 59, Status: "Active" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          totalSize: 2,
          done: true,
          records: [{ Id: "01p2", Name: "B", ApiVersion: 59, Status: "Active" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }));

    const client = createSalesforceToolingClient({
      instanceUrl: "https://example.my.salesforce.com",
      accessToken: "token",
      apiVersion: "59.0",
      maxAttempts: 1,
    });

    const classes = await client.queryAllApexClasses();
    expect(classes).toHaveLength(2);
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });
});