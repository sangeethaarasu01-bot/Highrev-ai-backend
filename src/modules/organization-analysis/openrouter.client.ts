import { AppError } from "../../middleware/error-handler.js";
import {
  buildOrganizationAnalysisPrompt,
  parseAnalysisResponse,
} from "./analysis-prompt.js";
import { postAiJson } from "./ai-provider-http.js";
import type { ClaudeClient } from "./claude.client.js";

export const OPENROUTER_CHAT_COMPLETIONS_URL =
  "https://openrouter.ai/api/v1/chat/completions";

export type OpenRouterClientOptions = {
  apiKey: string;
  model: string;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseMs?: number;
  referer?: string;
  title?: string;
};

function contentToText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((part) => contentToText(part)).filter(Boolean).join("\n");
  }
  if (content && typeof content === "object") {
    if (
      "text" in content &&
      typeof (content as { text: unknown }).text === "string"
    ) {
      return (content as { text: string }).text;
    }
    try {
      return JSON.stringify(content);
    } catch {
      return "";
    }
  }
  return "";
}

function extractOpenRouterText(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "";
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return "";
  }
  const first = choices[0];
  if (!first || typeof first !== "object") {
    return "";
  }
  const message = (
    first as {
      text?: unknown;
      message?: {
        content?: unknown;
        parsed?: unknown;
        reasoning?: unknown;
        reasoning_content?: unknown;
      };
    }
  ).message;
  const fromContent = contentToText(message?.content);
  if (fromContent.trim()) {
    return fromContent;
  }
  const fromParsed = contentToText(message?.parsed);
  if (fromParsed.trim()) {
    return fromParsed;
  }
  const fromReasoning = contentToText(
    message?.reasoning ?? message?.reasoning_content,
  );
  if (fromReasoning.trim()) {
    return fromReasoning;
  }
  return contentToText((first as { text?: unknown }).text);
}

export function createOpenRouterClient(
  input: OpenRouterClientOptions,
): ClaudeClient {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${input.apiKey}`,
  };
  if (input.referer) {
    headers["HTTP-Referer"] = input.referer;
  }
  headers["X-Title"] = input.title ?? "HighRev.ai";

  async function completeJson(request: {
    system: string;
    user: string;
    maxTokens?: number;
  }): Promise<string> {
    const payload = await postAiJson({
      url: OPENROUTER_CHAT_COMPLETIONS_URL,
      headers,
      body: {
        model: input.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        temperature: 0.2,
        max_tokens: request.maxTokens ?? input.maxTokens ?? 8192,
        response_format: { type: "json_object" },
        reasoning: { exclude: true, effort: "low" },
      },
      timeoutMs: input.timeoutMs ?? 90_000,
      maxRetries: input.maxRetries ?? 2,
      retryBaseMs: input.retryBaseMs ?? 400,
      apiKey: input.apiKey,
    });

    const text = extractOpenRouterText(payload);
    if (!text.trim()) {
      const payloadObject = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
      const choices = Array.isArray(payloadObject.choices) ? payloadObject.choices : [];
      const first = choices[0] && typeof choices[0] === "object" ? (choices[0] as Record<string, unknown>) : {};
      const finishReason =
        (typeof first.finish_reason === "string" && first.finish_reason) ||
        (typeof first.native_finish_reason === "string" && first.native_finish_reason) ||
        undefined;
      if (Object.keys(payloadObject).length === 0) {
        throw new AppError("AI provider request timed out", 504);
      }
      throw new AppError(
        finishReason
          ? `OpenRouter API returned an empty response (${finishReason})`
          : `OpenRouter API returned an empty response (payload keys: ${Object.keys(payloadObject).join(",")})`,
        502,
      );
    }
    return text;
  }

  return {
    completeJson,
    async analyzeOrganizationMetadata({ orgLabel, metadataContextJson }) {
      const { system, user } = buildOrganizationAnalysisPrompt({
        orgLabel,
        metadataContextJson,
      });
      return parseAnalysisResponse(await completeJson({ system, user }));
    },
  };
}
