import { z } from "zod";
import { AppError } from "../../middleware/error-handler.js";
import { extractJsonPayload } from "../organization-analysis/analysis-prompt.js";

export function parseGeneratorJson<T>(text: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, label: string): T {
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

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** First non-empty string among alternative keys models tend to use. */
export function pick(item: Json, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

/** Source text without surrounding Markdown fences. */
export function pickSource(item: Json, ...keys: string[]): string | undefined {
  const value = pick(item, ...keys);
  if (!value) return undefined;
  const fenced = /^\s*```[\w-]*\s*\n([\s\S]*?)\n?```\s*$/.exec(value);
  return fenced?.[1] ?? value;
}

export function pickNotes(item: Json, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = item[key];
    const text = Array.isArray(value) ? value.filter((v) => typeof v === "string").join(" ") : value;
    if (typeof text === "string" && text.trim()) return text.trim().slice(0, 2000);
  }
  return undefined;
}

export function pickDependencies(item: Json): string[] {
  const value = item.dependencies;
  const list = typeof value === "string" ? value.split(",") : Array.isArray(value) ? value : [];
  return list
    .map((entry) => (isObject(entry) ? pick(entry, "apiName", "name") : entry))
    .filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim()))
    .map((entry) => entry.trim().slice(0, 255))
    .slice(0, 40);
}

/** Strips file extensions and paths a model may attach to an API name. */
export function pickName(item: Json, ...keys: string[]): string | undefined {
  return pick(item, ...keys)
    ?.trim()
    .split("/")
    .pop()
    ?.replace(/\.(cls|trigger|js|html|css|xml|flow|flow-meta|field-meta|object-meta|validationRule-meta|permissionset-meta)(\.xml)?$/i, "")
    .replace(/\.(flow|field|object|validationRule|permissionset|js)-meta$/i, "");
}

/**
 * Accepts the list under its expected key, a common alternative, a bare array,
 * or a single object, and normalizes each entry before validation.
 */
export function generatorList<T extends z.ZodTypeAny>(
  key: string,
  alternatives: string[],
  item: T,
  max: number,
  normalize: (item: Json) => Json,
) {
  return z.preprocess(
    (value) => {
      let list: unknown = value;
      if (isObject(value)) {
        list = [key, ...alternatives].map((name) => value[name]).find((entry) => entry !== undefined);
        if (list === undefined && Object.keys(value).some((name) => /^(apiName|developerName|name)$/.test(name))) {
          list = [value];
        } else if (isObject(list)) {
          list = [list];
        }
      }
      return { [key]: Array.isArray(list) ? list.map((entry) => (isObject(entry) ? normalize(entry) : entry)) : list };
    },
    z.object({ [key]: z.array(item).min(1).max(max) }),
  ) as unknown as z.ZodType<Record<string, Array<z.infer<T>>>, z.ZodTypeDef, unknown>;
}

/** Matches a returned name to the requested component, ignoring case. */
export function matchComponent<T extends { apiName: string }>(
  name: string,
  requested: T[],
  onlyOne: boolean,
): T | undefined {
  return (
    requested.find((item) => item.apiName.toLowerCase() === name.toLowerCase()) ??
    (onlyOne && requested.length === 1 ? requested[0] : undefined)
  );
}
