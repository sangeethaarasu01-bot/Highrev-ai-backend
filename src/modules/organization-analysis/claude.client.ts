import { AppError } from "../../middleware/error-handler.js";
import {
  buildOrganizationAnalysisPrompt,
  parseAnalysisResponse,
} from "./analysis-prompt.js";
import { postAiJson } from "./ai-provider-http.js";
import type { ClaudeAnalysisResponse } from "./organization-analysis.types.js";

export type ClaudeClient = {
  analyzeOrganizationMetadata(input: {
    orgLabel: string;
    metadataContextJson: string;
  }): Promise<ClaudeAnalysisResponse>;
  completeJson(input: {
    system: string;
    user: string;
    maxTokens?: number;
  }): Promise<string>;
};

function extractClaudeText(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "";
  }
  const content = (payload as { content?: Array<{ type?: string; text?: string }> })
    .content;
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .filter((part) => part.type === "text" && part.text)
    .map((part) => part.text)
    .join("\n");
}

export function createClaudeClient(input: {
  apiKey: string;
  model: string;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseMs?: number;
}): ClaudeClient {
  async function completeJson(request: {
    system: string;
    user: string;
    maxTokens?: number;
  }): Promise<string> {
    const payload = await postAiJson({
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "content-type": "application/json",
        "x-api-key": input.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: {
        model: input.model,
        max_tokens: request.maxTokens ?? input.maxTokens ?? 8192,
        system: request.system,
        messages: [{ role: "user", content: request.user }],
        temperature: 0.2,
      },
      timeoutMs: input.timeoutMs ?? 90_000,
      maxRetries: input.maxRetries ?? 2,
      retryBaseMs: input.retryBaseMs ?? 400,
      apiKey: input.apiKey,
    });

    const text = extractClaudeText(payload);
    if (!text.trim()) {
      throw new AppError("Claude API returned an empty response", 502);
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
