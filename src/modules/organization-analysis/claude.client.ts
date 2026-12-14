import { z } from "zod";
import { AppError } from "../../middleware/error-handler.js";
import {
  ANALYSIS_CATEGORIES,
  ANALYSIS_SEVERITIES,
  type ClaudeAnalysisResponse,
} from "./organization-analysis.types.js";

const findingSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().min(1).max(8000),
  category: z.enum(ANALYSIS_CATEGORIES),
  severity: z.enum(ANALYSIS_SEVERITIES),
  affectedComponent: z.string().min(1).max(500),
  componentApiName: z.string().min(1).max(255),
  evidence: z.string().min(1).max(8000),
  technicalExplanation: z.string().min(1).max(8000),
  recommendation: z.string().min(1).max(4000),
  impact: z.string().min(1).max(4000),
  suggestedRemediation: z.string().min(1).max(4000),
});

const analysisResponseSchema = z.object({
  analysisStatus: z.enum(["complete", "incomplete"]),
  completenessNotes: z.string().max(4000).optional(),
  executiveSummary: z.string().min(1).max(8000),
  riskSummary: z.string().min(1).max(4000),
  findings: z.array(findingSchema).max(80),
});

export type ClaudeClient = {
  analyzeOrganizationMetadata(input: {
    orgLabel: string;
    metadataContextJson: string;
  }): Promise<ClaudeAnalysisResponse>;
};

function extractJsonPayload(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new AppError("Claude response did not contain valid JSON", 502);
  }
}

export function createClaudeClient(input: {
  apiKey: string;
  model: string;
  maxTokens?: number;
}): ClaudeClient {
  return {
    async analyzeOrganizationMetadata({ orgLabel, metadataContextJson }) {
      const system = [
        "You are a senior Salesforce architect performing an audit of a Salesforce org using ONLY the extracted metadata JSON provided.",
        "Never invent metadata, objects, fields, classes, flows, or permissions that are not evidenced in the input.",
        "If metadata is missing or sparse for a domain, set analysisStatus to incomplete and explain gaps in completenessNotes.",
        "Return ONLY a single JSON object matching the required schema. No markdown outside the JSON.",
        "Each finding must cite concrete evidence from the provided metadata (counts, API names, relationships, permissions, etc.).",
      ].join(" ");

      const user = [
        `Analyze Salesforce organization: ${orgLabel}`,
        "",
        "Required JSON schema:",
        JSON.stringify(
          {
            analysisStatus: "complete | incomplete",
            completenessNotes: "string optional",
            executiveSummary: "string",
            riskSummary: "string",
            findings: [
              {
                title: "string",
                description: "string",
                category: ANALYSIS_CATEGORIES.join(" | "),
                severity: ANALYSIS_SEVERITIES.join(" | "),
                affectedComponent: "string",
                componentApiName: "string",
                evidence: "string",
                technicalExplanation: "string",
                recommendation: "string",
                impact: "string",
                suggestedRemediation: "string",
              },
            ],
          },
          null,
          2,
        ),
        "",
        "Extracted metadata JSON:",
        metadataContextJson,
      ].join("\n");

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": input.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: input.model,
          max_tokens: input.maxTokens ?? 8192,
          system,
          messages: [{ role: "user", content: user }],
          temperature: 0.2,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
        content?: Array<{ type?: string; text?: string }>;
      };

      if (!response.ok) {
        throw new AppError(
          payload.error?.message ?? `Claude API request failed (${response.status})`,
          response.status >= 500 ? 502 : 400,
        );
      }

      const text = (payload.content ?? [])
        .filter((part) => part.type === "text" && part.text)
        .map((part) => part.text)
        .join("\n");

      if (!text.trim()) {
        throw new AppError("Claude API returned an empty response", 502);
      }

      const parsed = analysisResponseSchema.parse(extractJsonPayload(text));
      return parsed;
    },
  };
}