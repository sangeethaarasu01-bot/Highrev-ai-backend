import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/middleware/error-handler.js";
import {
  createOpenRouterClient,
  OPENROUTER_CHAT_COMPLETIONS_URL,
} from "../src/modules/organization-analysis/openrouter.client.js";
import { SAMPLE_ANALYSIS_RESPONSE, jsonHeaders } from "./analysis-fixtures.js";

const API_KEY = "test-openrouter-key";
const MODEL = "test-openrouter-model";

function createClient() {
  return createOpenRouterClient({
    apiKey: API_KEY,
    model: MODEL,
    timeoutMs: 40,
    maxRetries: 2,
    retryBaseMs: 1,
    referer: "http://localhost:3000",
  });
}

describe("OpenRouter client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the configured model, system and user messages, and parses a successful response", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(OPENROUTER_CHAT_COMPLETIONS_URL);
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe(MODEL);
      expect(body.response_format).toEqual({ type: "json_object" });
      expect(body.reasoning).toEqual({ exclude: true, effort: "low" });
      expect(body.messages[0]).toMatchObject({ role: "system" });
      expect(body.messages[1]).toMatchObject({ role: "user" });
      expect(body.messages[1].content).toContain("Mock Org");
      expect(body.messages[1].content).toContain("SampleObj__c");
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
      expect(headers.get("HTTP-Referer")).toBe("http://localhost:3000");
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          choices: [
            { message: { content: JSON.stringify(SAMPLE_ANALYSIS_RESPONSE) } },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createClient().analyzeOrganizationMetadata({
      orgLabel: "Mock Org",
      metadataContextJson: JSON.stringify({ objects: [{ apiName: "SampleObj__c" }] }),
    });

    expect(result.findings[0]?.componentApiName).toBe("SampleObj__c");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to reasoning text when message content is null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: null,
                reasoning: JSON.stringify(SAMPLE_ANALYSIS_RESPONSE),
              },
            },
          ],
        }),
      })),
    );

    const result = await createClient().analyzeOrganizationMetadata({
      orgLabel: "Mock Org",
      metadataContextJson: "{}",
    });
    expect(result.findings[0]?.componentApiName).toBe("SampleObj__c");
  });

  it("parses assistant content when OpenRouter returns a JSON object instead of a string", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          choices: [{ message: { content: SAMPLE_ANALYSIS_RESPONSE } }],
        }),
      })),
    );

    const result = await createClient().analyzeOrganizationMetadata({
      orgLabel: "Mock Org",
      metadataContextJson: "{}",
    });
    expect(result.findings[0]?.componentApiName).toBe("SampleObj__c");
  });

  it("maps HTTP 401 to an authentication error without exposing the API key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        headers: jsonHeaders(),
        json: async () => ({
          error: { message: `Invalid key ${API_KEY}` },
        }),
      })),
    );

    try {
      await createClient().analyzeOrganizationMetadata({
        orgLabel: "Mock Org",
        metadataContextJson: "{}",
      });
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).statusCode).toBe(401);
      expect((error as AppError).message).toBe("AI provider authentication failed");
      expect((error as AppError).message).not.toContain(API_KEY);
    }
  });

  it("retries a rate-limit response a bounded number of times then fails", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 429,
      headers: jsonHeaders("0"),
      json: async () => ({ error: { message: "Rate limit" } }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      await createClient().analyzeOrganizationMetadata({
        orgLabel: "Mock Org",
        metadataContextJson: "{}",
      });
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).statusCode).toBe(429);
      expect((error as AppError).message).toBe("AI provider rate limit exceeded");
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("times out when the provider does not respond", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortError = new Error("The operation was aborted");
            abortError.name = "AbortError";
            reject(abortError);
          });
        });
      }),
    );

    try {
      await createClient().analyzeOrganizationMetadata({
        orgLabel: "Mock Org",
        metadataContextJson: "{}",
      });
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).statusCode).toBe(504);
      expect((error as AppError).message).toBe("AI provider request timed out");
    }
  });

  it("rejects invalid JSON in the assistant response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          choices: [{ message: { content: "this is not json" } }],
        }),
      })),
    );

    await expect(
      createClient().analyzeOrganizationMetadata({
        orgLabel: "Mock Org",
        metadataContextJson: "{}",
      }),
    ).rejects.toMatchObject({
      message: "AI response did not contain valid JSON",
      statusCode: 502,
    });
  });

  it("maps HTTP 5xx after bounded retries", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 503,
      headers: jsonHeaders(),
      json: async () => ({ error: { message: "unavailable" } }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createClient().analyzeOrganizationMetadata({
        orgLabel: "Mock Org",
        metadataContextJson: "{}",
      }),
    ).rejects.toMatchObject({
      message: "AI provider request failed",
      statusCode: 502,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects a schema-invalid JSON analysis payload", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: jsonHeaders(),
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  analysisStatus: "complete",
                  executiveSummary: "x",
                  riskSummary: "x",
                  findings: [{ title: "incomplete finding" }],
                }),
              },
            },
          ],
        }),
      })),
    );

    await expect(
      createClient().analyzeOrganizationMetadata({
        orgLabel: "Mock Org",
        metadataContextJson: "{}",
      }),
    ).rejects.toMatchObject({
      message: "AI response did not match the required analysis schema",
      statusCode: 502,
    });
  });
});
