import { z } from "zod";
import { AppError } from "../../middleware/error-handler.js";
import { extractJsonPayload } from "../organization-analysis/analysis-prompt.js";
import {
  SALESFORCE_COMPONENT_TYPES,
  COMPONENT_EXISTENCE,
  type TechnicalDesignResult,
} from "./technical-design.types.js";

const componentSchema = z.object({
  componentType: z.enum(SALESFORCE_COMPONENT_TYPES),
  apiName: z.string().min(1).max(255),
  parentObjectApiName: z.string().min(1).max(255).optional(),
  existence: z.enum(COMPONENT_EXISTENCE),
  reusable: z.boolean(),
  rationale: z.string().min(1).max(4000),
});

const acceptanceMappingSchema = z.object({
  criterion: z.string().min(1).max(2000),
  technicalImplementation: z.string().min(1).max(4000),
  validationApproach: z.string().min(1).max(4000),
  unmappedReason: z.string().max(2000).optional(),
});

const technicalDesignSchema = z.object({
  storyId: z.string().min(1).max(40),
  storyTitle: z.string().min(1).max(500),
  storyDescription: z.string().min(1).max(8000),
  acceptanceCriteria: z.array(z.string().min(1).max(2000)).max(20),
  components: z.array(componentSchema).max(80),
  reusableComponents: z.array(z.string().min(1).max(255)).max(80),
  implementationApproach: z.object({
    summary: z.string().min(1).max(8000),
    whatNeedsToBeImplemented: z.string().min(1).max(8000),
    componentsInvolved: z.array(z.string().min(1).max(500)).max(40),
    whyEachComponentIsRequired: z.array(z.string().min(1).max(2000)).max(40),
    dependencies: z.array(z.string().min(1).max(2000)).max(40),
    executionSequence: z.array(z.string().min(1).max(2000)).max(40),
    technicalConsiderations: z.array(z.string().min(1).max(2000)).max(40),
    securityConsiderations: z.array(z.string().min(1).max(2000)).max(40),
    governorLimitConsiderations: z.array(z.string().min(1).max(2000)).max(40),
    potentialRisks: z.array(z.string().min(1).max(2000)).max(40),
  }),
  acceptanceCriteriaMappings: z.array(acceptanceMappingSchema).max(20),
  missingInformation: z.object({
    missingSalesforceFields: z.array(z.string().min(1).max(2000)).max(40),
    unclearBusinessRules: z.array(z.string().min(1).max(2000)).max(40),
    missingPermissions: z.array(z.string().min(1).max(2000)).max(40),
    unclearAutomationConditions: z.array(z.string().min(1).max(2000)).max(40),
    ambiguousRequirements: z.array(z.string().min(1).max(2000)).max(40),
  }),
  assumptions: z.array(z.string().min(1).max(2000)).max(40),
  inventoryCorrections: z.array(z.string().min(1).max(2000)).max(40).default([]),
});

const SYSTEM = [
  "You are a senior Salesforce technical architect creating implementation plans only.",
  "Use ONLY the provided project details, approved user story, requirement analysis, and Salesforce metadata inventory.",
  "Do not generate Apex code, LWC code, Flow XML, or any deployable metadata.",
  "Do not invent Salesforce objects, fields, classes, flows, LWCs, permission sets, or business requirements.",
  "Mark a component existence as existing only when it appears in the provided Salesforce inventory.",
  "If a needed component is not in the inventory, mark it proposed and explain why.",
  "Prefer reusing existing objects, fields, Apex, Flows, and LWCs instead of duplicating them.",
  "Map every approved acceptance criterion to a technical implementation and a testable validation approach.",
  "If a criterion cannot be mapped, set unmappedReason instead of inventing coverage.",
  "Clearly separate existing metadata, proposed new components, and assumptions.",
  "Return ONLY a JSON object matching the required schema.",
].join(" ");

export function buildTechnicalDesignPrompt(input: {
  projectName: string;
  projectPrompt: string;
  storyJson: string;
  analysisJson: string;
  inventoryJson: string;
}): { system: string; user: string } {
  const user = [
    `Project name: ${input.projectName}`,
    "",
    "Project prompt:",
    input.projectPrompt,
    "",
    "Approved user story JSON:",
    input.storyJson,
    "",
    "Requirement analysis JSON:",
    input.analysisJson,
    "",
    "Extracted Salesforce organization inventory. Treat this as the only source of existing metadata:",
    input.inventoryJson,
    "",
    "Create a technical implementation plan for this approved story.",
    "Do not write code. Do not claim a component already exists unless it is listed in the inventory.",
    "",
    "Return a JSON object with keys:",
    "storyId, storyTitle, storyDescription, acceptanceCriteria[],",
    `components[{ componentType (${SALESFORCE_COMPONENT_TYPES.join("|")}), apiName, parentObjectApiName?, existence (existing|proposed), reusable, rationale }],`,
    "reusableComponents[],",
    "implementationApproach{ summary, whatNeedsToBeImplemented, componentsInvolved[], whyEachComponentIsRequired[], dependencies[], executionSequence[], technicalConsiderations[], securityConsiderations[], governorLimitConsiderations[], potentialRisks[] },",
    "acceptanceCriteriaMappings[{ criterion, technicalImplementation, validationApproach, unmappedReason? }],",
    "missingInformation{ missingSalesforceFields[], unclearBusinessRules[], missingPermissions[], unclearAutomationConditions[], ambiguousRequirements[] },",
    "assumptions[], inventoryCorrections[].",
  ].join("\n");

  return { system: SYSTEM, user };
}

const COMPONENT_TYPE_ALIASES: Record<string, (typeof SALESFORCE_COMPONENT_TYPES)[number]> = {
  standard_object: "standard_object",
  "standard object": "standard_object",
  custom_object: "custom_object",
  "custom object": "custom_object",
  existing_field: "existing_field",
  "existing field": "existing_field",
  field: "existing_field",
  custom_field: "new_field",
  "custom field": "new_field",
  new_field: "new_field",
  "new field": "new_field",
  relationship: "relationship",
  apex_class: "apex_class",
  "apex class": "apex_class",
  apex: "apex_class",
  apex_trigger: "apex_trigger",
  "apex trigger": "apex_trigger",
  trigger: "apex_trigger",
  record_triggered_flow: "record_triggered_flow",
  "record-triggered flow": "record_triggered_flow",
  "record triggered flow": "record_triggered_flow",
  screen_flow: "screen_flow",
  "screen flow": "screen_flow",
  flow: "record_triggered_flow",
  lwc: "lwc",
  "lightning web component": "lwc",
  validation_rule: "validation_rule",
  "validation rule": "validation_rule",
  permission_set: "permission_set",
  "permission set": "permission_set",
  profile: "profile",
};

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => (typeof item === "string" ? item.trim() : String(item ?? "").trim()))
    .filter(Boolean)
    .slice(0, 40);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function resolveComponentType(rawType: string): (typeof SALESFORCE_COMPONENT_TYPES)[number] | undefined {
  if (COMPONENT_TYPE_ALIASES[rawType]) {
    return COMPONENT_TYPE_ALIASES[rawType];
  }
  if (rawType.includes("field")) return "new_field";
  if (rawType.includes("object")) return "custom_object";
  if (rawType.includes("screen") && rawType.includes("flow")) return "screen_flow";
  if (rawType.includes("flow")) return "record_triggered_flow";
  if (rawType.includes("trigger")) return "apex_trigger";
  if (rawType.includes("apex") || rawType.includes("class")) return "apex_class";
  if (rawType.includes("lwc") || rawType.includes("lightning")) return "lwc";
  if (rawType.includes("permission")) return "permission_set";
  if (rawType.includes("profile")) return "profile";
  if (rawType.includes("validat")) return "validation_rule";
  if (rawType.includes("lookup") || rawType.includes("master") || rawType.includes("relat")) {
    return "relationship";
  }
  return undefined;
}

function normalizeComponent(value: unknown) {
  const item = asObject(value);
  const rawType = String(item.componentType ?? item.type ?? "")
    .trim()
    .toLowerCase();
  const existenceRaw = String(item.existence ?? "")
    .trim()
    .toLowerCase();
  const componentType = resolveComponentType(rawType);
  if (!componentType) {
    return null;
  }
  return {
    componentType,
    apiName: String(item.apiName ?? item.name ?? "").trim(),
    parentObjectApiName: String(item.parentObjectApiName ?? item.objectApiName ?? "").trim() || undefined,
    existence: existenceRaw === "existing" ? "existing" : "proposed",
    reusable: item.reusable === true || item.reusable === "true",
    rationale: String(item.rationale ?? item.reason ?? "Not specified by the model.").trim() || "Not specified by the model.",
  };
}

function normalizeTechnicalDesignPayload(value: unknown): unknown {
  const raw = asObject(value);
  const approach = asObject(raw.implementationApproach ?? raw.approach);
  const missing = asObject(raw.missingInformation);
  return {
    storyId: String(raw.storyId ?? "US-000").trim() || "US-000",
    storyTitle: String(raw.storyTitle ?? raw.title ?? "Untitled design").trim() || "Untitled design",
    storyDescription: String(raw.storyDescription ?? raw.description ?? "No description provided.").trim(),
    acceptanceCriteria: asStringArray(raw.acceptanceCriteria),
    components: Array.isArray(raw.components)
      ? raw.components.map(normalizeComponent).filter((item): item is NonNullable<typeof item> => item !== null)
      : [],
    reusableComponents: asStringArray(raw.reusableComponents),
    implementationApproach: {
      summary: String(approach.summary ?? "No implementation summary was provided.").trim(),
      whatNeedsToBeImplemented: String(
        approach.whatNeedsToBeImplemented ?? approach.summary ?? "Not specified by the model.",
      ).trim(),
      componentsInvolved: asStringArray(approach.componentsInvolved),
      whyEachComponentIsRequired: asStringArray(approach.whyEachComponentIsRequired),
      dependencies: asStringArray(approach.dependencies),
      executionSequence: asStringArray(approach.executionSequence),
      technicalConsiderations: asStringArray(approach.technicalConsiderations),
      securityConsiderations: asStringArray(approach.securityConsiderations),
      governorLimitConsiderations: asStringArray(approach.governorLimitConsiderations),
      potentialRisks: asStringArray(approach.potentialRisks),
    },
    acceptanceCriteriaMappings: Array.isArray(raw.acceptanceCriteriaMappings)
      ? raw.acceptanceCriteriaMappings.map((item) => {
          const mapping = asObject(item);
          return {
            criterion: String(mapping.criterion ?? "").trim(),
            technicalImplementation: String(
              mapping.technicalImplementation ?? "Not specified by the model.",
            ).trim(),
            validationApproach: String(
              mapping.validationApproach ?? "Requires analyst confirmation.",
            ).trim(),
            unmappedReason: String(mapping.unmappedReason ?? "").trim() || undefined,
          };
        })
      : [],
    missingInformation: {
      missingSalesforceFields: asStringArray(missing.missingSalesforceFields),
      unclearBusinessRules: asStringArray(missing.unclearBusinessRules),
      missingPermissions: asStringArray(missing.missingPermissions),
      unclearAutomationConditions: asStringArray(missing.unclearAutomationConditions),
      ambiguousRequirements: asStringArray(missing.ambiguousRequirements),
    },
    assumptions: asStringArray(raw.assumptions),
    inventoryCorrections: asStringArray(raw.inventoryCorrections),
  };
}

export function parseTechnicalDesignResponse(text: string): TechnicalDesignResult {
  const extracted = extractJsonPayload(text);
  const raw = asObject(extracted);
  const hasCoreSections =
    Array.isArray(raw.components) ||
    (raw.implementationApproach && typeof raw.implementationApproach === "object") ||
    Array.isArray(raw.acceptanceCriteriaMappings);
  if (!hasCoreSections) {
    throw new AppError(
      "AI response did not match the required technical design schema",
      502,
    );
  }
  const parsed = technicalDesignSchema.safeParse(normalizeTechnicalDesignPayload(extracted));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const detail = issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid JSON";
    throw new AppError(
      `AI response did not match the required technical design schema (${detail})`,
      502,
    );
  }
  return parsed.data;
}
