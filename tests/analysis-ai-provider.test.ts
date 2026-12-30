import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import {
  createAnalysisAiClient,
  resolveAnalysisAiProvider,
} from "../src/modules/organization-analysis/analysis-ai.js";
import { createOpenRouterClient } from "../src/modules/organization-analysis/openrouter.client.js";
import { createClaudeClient } from "../src/modules/organization-analysis/claude.client.js";

function envFor(overrides: Record<string, string | undefined>) {
  return parseEnv({ ...process.env, ...overrides });
}

describe("AI provider selection", () => {
  it("selects OpenRouter when AI_PROVIDER=openrouter", () => {
    const env = envFor({
      AI_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "test-openrouter-key",
      OPENROUTER_MODEL: "test-openrouter-model",
    });
    const selected = resolveAnalysisAiProvider(env);
    expect(selected).toEqual({
      provider: "openrouter",
      apiKey: "test-openrouter-key",
      model: "test-openrouter-model",
    });
    expect(createAnalysisAiClient(env, selected)).toEqual(
      expect.objectContaining({
        analyzeOrganizationMetadata: expect.any(Function),
        completeJson: expect.any(Function),
      }),
    );
  });

  it("selects Anthropic when AI_PROVIDER=anthropic", () => {
    const env = envFor({
      AI_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: "test-anthropic-key",
      ANTHROPIC_MODEL: "claude-sonnet-4-20250514",
    });
    const selected = resolveAnalysisAiProvider(env);
    expect(selected).toEqual({
      provider: "anthropic",
      apiKey: "test-anthropic-key",
      model: "claude-sonnet-4-20250514",
    });
  });

  it("does not silently substitute an OpenRouter model", () => {
    const env = envFor({
      AI_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "test-openrouter-key",
      OPENROUTER_MODEL: "openrouter/free",
    });
    expect(resolveAnalysisAiProvider(env).model).toBe("openrouter/free");
  });

  it("builds provider-specific clients", () => {
    const openrouter = createOpenRouterClient({
      apiKey: "test-openrouter-key",
      model: "test-openrouter-model",
    });
    const anthropic = createClaudeClient({
      apiKey: "test-anthropic-key",
      model: "claude-sonnet-4-20250514",
    });
    expect(typeof openrouter.analyzeOrganizationMetadata).toBe("function");
    expect(typeof openrouter.completeJson).toBe("function");
    expect(typeof anthropic.analyzeOrganizationMetadata).toBe("function");
    expect(typeof anthropic.completeJson).toBe("function");
  });
});
