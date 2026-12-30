import { z } from "zod";
import { AppError } from "../../middleware/error-handler.js";
import { extractJsonPayload } from "../organization-analysis/analysis-prompt.js";

export function parseGeneratorJson<T>(text: string, schema: z.ZodType<T>, label: string): T {
  const parsed = schema.safeParse(extractJsonPayload(text));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const detail = issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid JSON";
    throw new AppError(`AI response did not match the required ${label} schema (${detail})`, 502);
  }
  return parsed.data;
}

export const generatedSourceFileSchema = z.object({
  apiName: z.string().min(1).max(80),
  parentObjectApiName: z.string().min(1).max(80).optional(),
  source: z.string().min(1).max(200_000),
  dependencies: z.array(z.string().min(1).max(255)).max(40).default([]),
  notes: z.string().max(2000).optional(),
});
