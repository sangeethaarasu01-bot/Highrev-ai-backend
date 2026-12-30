import { isConfiguredApiKey } from "../../config/ai-secrets.js";
import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { createClaudeClient, type ClaudeClient } from "./claude.client.js";
import { createOpenRouterClient } from "./openrouter.client.js";

export type AnalysisAiProviderId = "openrouter" | "anthropic";

export type SelectedAnalysisAi = {
  provider: AnalysisAiProviderId;
  apiKey: string;
  model: string;
};

export function resolveAnalysisAiProvider(env: Env): SelectedAnalysisAi {
  if (env.AI_PROVIDER === "openrouter") {
    const apiKey = env.OPENROUTER_API_KEY?.trim() ?? "";
    const model = env.OPENROUTER_MODEL?.trim() ?? "";
    if (!isConfiguredApiKey(apiKey) || !model) {
      throw new AppError(
        "OpenRouter is selected but OPENROUTER_API_KEY or OPENROUTER_MODEL is not configured",
        500,
      );
    }
    return { provider: "openrouter", apiKey, model };
  }

  const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (!isConfiguredApiKey(apiKey)) {
    throw new AppError(
      "Anthropic is selected but ANTHROPIC_API_KEY is not configured",
      500,
    );
  }
  return {
    provider: "anthropic",
    apiKey,
    model: env.ANTHROPIC_MODEL,
  };
}

export function createAnalysisAiClient(
  env: Env,
  selected: SelectedAnalysisAi,
  options?: { timeoutMs?: number; maxTokens?: number },
): ClaudeClient {
  if (selected.provider === "openrouter") {
    return createOpenRouterClient({
      apiKey: selected.apiKey,
      model: selected.model,
      maxTokens: options?.maxTokens,
      timeoutMs: options?.timeoutMs ?? env.ORGANIZATION_ANALYSIS_TIMEOUT_MS,
      maxRetries: env.ORGANIZATION_ANALYSIS_MAX_PROVIDER_RETRIES,
      retryBaseMs: env.ORGANIZATION_ANALYSIS_RETRY_BASE_MS,
      referer: env.FRONTEND_URL,
    });
  }

  return createClaudeClient({
    apiKey: selected.apiKey,
    model: selected.model,
    maxTokens: options?.maxTokens,
    timeoutMs: options?.timeoutMs ?? env.ORGANIZATION_ANALYSIS_TIMEOUT_MS,
    maxRetries: env.ORGANIZATION_ANALYSIS_MAX_PROVIDER_RETRIES,
    retryBaseMs: env.ORGANIZATION_ANALYSIS_RETRY_BASE_MS,
  });
}

export function providerNotConfiguredCode(
  provider: AnalysisAiProviderId,
): string {
  return provider === "openrouter"
    ? "OPENROUTER_NOT_CONFIGURED"
    : "ANTHROPIC_NOT_CONFIGURED";
}
