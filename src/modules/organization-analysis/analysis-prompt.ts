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

export function buildOrganizationAnalysisPrompt(input: {
  orgLabel: string;
  metadataContextJson: string;
}): { system: string; user: string } {
  const system = [
    "You are a senior Salesforce architect performing an audit of a Salesforce org using ONLY the extracted metadata JSON provided.",
    "Never invent metadata, objects, fields, classes, flows, or permissions that are not evidenced in the input.",
    "If metadata is missing or sparse for a domain, set analysisStatus to incomplete and explain gaps in completenessNotes.",
    "Return ONLY a single JSON object matching the required schema. No markdown outside the JSON.",
    "Each finding must cite concrete evidence from the provided metadata (counts, API names, relationships, permissions, etc.).",
  ].join(" ");

  const user = [
    `Analyze Salesforce organization: ${input.orgLabel}`,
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
    input.metadataContextJson,
  ].join("\n");

  return { system, user };
}

export function extractJsonPayload(text: string): unknown {
  // Valid JSON may itself contain Markdown code fences inside string values.
  try {
    return JSON.parse(text.trim());
  } catch {
    // Fall through to fence and brace extraction.
  }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        throw new AppError("AI response did not contain valid JSON", 502);
      }
    }
    throw new AppError("AI response did not contain valid JSON", 502);
  }
}

export function parseAnalysisResponse(text: string): ClaudeAnalysisResponse {
  if (!text.trim()) {
    throw new AppError("AI provider returned an empty response", 502);
  }

  const parsed = analysisResponseSchema.safeParse(extractJsonPayload(text));
  if (!parsed.success) {
    throw new AppError(
      "AI response did not match the required analysis schema",
      502,
    );
  }
  return parsed.data;
}
