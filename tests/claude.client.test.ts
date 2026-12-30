import { afterEach, describe, expect, it, vi } from "vitest";
import { createClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import { SAMPLE_ANALYSIS_RESPONSE, jsonHeaders } from "./analysis-fixtures.js";

describe("Claude client compatibility", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("still calls the Anthropic Messages API with the shared analysis prompt", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("claude-sonnet-4-20250514");
      expect(body.system).toContain("senior Salesforce architect");
      expect(body.messages[0].content).toContain("SampleObj__c");
      const headers = new Headers(init?.headers);
      expect(headers.get("x-api-key")).toBe("test-anthropic-key");
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          content: [
            { type: "text", text: JSON.stringify(SAMPLE_ANALYSIS_RESPONSE) },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createClaudeClient({
      apiKey: "test-anthropic-key",
      model: "claude-sonnet-4-20250514",
      timeoutMs: 40,
      maxRetries: 0,
      retryBaseMs: 1,
    }).analyzeOrganizationMetadata({
      orgLabel: "Mock Org",
      metadataContextJson: JSON.stringify({ objects: [{ apiName: "SampleObj__c" }] }),
    });

    expect(result.executiveSummary).toBe(SAMPLE_ANALYSIS_RESPONSE.executiveSummary);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
