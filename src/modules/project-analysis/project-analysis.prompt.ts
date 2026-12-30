import { z } from "zod";
import { AppError } from "../../middleware/error-handler.js";
import { extractJsonPayload } from "../organization-analysis/analysis-prompt.js";
import {
  USER_STORY_PRIORITIES,
  type GeneratedUserStory,
  type RequirementAnalysisResult,
} from "./project-analysis.types.js";

const requirementItemSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(500),
  description: z.string().min(1).max(4000),
  source: z.string().max(500).optional(),
});

const requirementAnalysisSchema = z.object({
  businessRequirements: z.array(requirementItemSchema).max(80),
  functionalRequirements: z.array(requirementItemSchema).max(80),
  nonFunctionalRequirements: z.array(requirementItemSchema).max(80),
  businessRules: z.array(requirementItemSchema).max(80),
  userRoles: z.array(z.string().min(1).max(200)).max(40),
  salesforceObjects: z
    .array(
      z.object({
        objectApiName: z.string().min(1).max(255),
        fields: z.array(z.string().min(1).max(255)).max(40),
        notes: z.string().max(2000).optional(),
      }),
    )
    .max(40),
  integrations: z.array(requirementItemSchema).max(40),
  technicalConstraints: z.array(requirementItemSchema).max(40),
  missingInformation: z.array(z.string().min(1).max(2000)).max(40),
  clarificationQuestions: z.array(z.string().min(1).max(2000)).max(40),
  assumptions: z.array(z.string().min(1).max(2000)).max(40),
});

const userStorySchema = z.object({
  storyId: z.string().regex(/^US-\d{3,}$/),
  // Grouping label only; an unusable value must not fail generation.
  feature: z
    .unknown()
    .transform((value) =>
      typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : undefined,
    )
    .optional(),
  title: z.string().min(1).max(500),
  description: z.string().min(1).max(8000),
  userRole: z.string().min(1).max(200),
  statement: z.string().min(1).max(2000),
  acceptanceCriteria: z.array(z.string().min(1).max(2000)).min(1).max(20),
  priority: z.enum(USER_STORY_PRIORITIES),
  relatedRequirements: z.array(z.string().min(1).max(80)).max(20),
  dependencies: z.array(z.string().min(1).max(500)).max(20),
  salesforceComponents: z.array(z.string().min(1).max(255)).max(20),
  assumptions: z.array(z.string().min(1).max(2000)).max(20),
});

const userStoryResponseSchema = z.object({
  stories: z.array(userStorySchema).max(80),
});

const REQUIREMENT_SYSTEM = [
  "You are a senior Salesforce business analyst.",
  "Use ONLY the provided project name, project prompt, extracted document text, and optional Salesforce metadata.",
  "Never invent requirements, objects, fields, integrations, or roles that are not evidenced.",
  "If information is missing or ambiguous, record it in missingInformation and clarificationQuestions.",
  "State assumptions separately. Do not treat assumptions as confirmed requirements.",
  "Return ONLY a JSON object matching the required schema.",
].join(" ");

const STORY_SYSTEM = [
  "You are a senior Salesforce business analyst writing user stories.",
  "Use ONLY the provided requirement analysis, project prompt, and document evidence.",
  "Never invent functionality that is not evidenced in those inputs.",
  "Each user story statement MUST use: As a [user role], I want [functionality], so that [business benefit].",
  "Acceptance criteria must be clear, testable, and specific.",
  "Do not generate Salesforce Apex, LWC, Flow XML, or any code.",
  "Return ONLY a JSON object matching the required schema.",
].join(" ");

export function buildRequirementAnalysisPrompt(input: {
  projectName: string;
  projectPrompt: string;
  documentSections: Array<{ originalName: string; text: string }>;
  salesforceMetadataJson?: string;
  previousPartialJson?: string;
  chunkIndex: number;
  chunkCount: number;
}): { system: string; user: string } {
  const user = [
    `Project name: ${input.projectName}`,
    "",
    "Project prompt:",
    input.projectPrompt,
    "",
    input.chunkCount > 1
      ? `This is document chunk ${input.chunkIndex + 1} of ${input.chunkCount}. Extract requirements evidenced in this chunk. Do not drop requirements to save space.`
      : "Analyze the full provided project materials.",
    "",
    "Extracted documents:",
    input.documentSections.length === 0
      ? "(No extracted document text was available.)"
      : input.documentSections
          .map((section) => `--- ${section.originalName} ---\n${section.text}`)
          .join("\n\n"),
    "",
    "Salesforce organization metadata (optional, may be absent):",
    input.salesforceMetadataJson ?? "(No Salesforce metadata was available or authorized.)",
    "",
    input.previousPartialJson
      ? `Previously extracted requirements JSON to merge with. Preserve earlier items and add only new evidenced items:\n${input.previousPartialJson}`
      : "",
    "",
    "Required JSON schema:",
    JSON.stringify(
      {
        businessRequirements: [{ id: "BR-001", title: "string", description: "string", source: "string optional" }],
        functionalRequirements: [{ id: "FR-001", title: "string", description: "string", source: "string optional" }],
        nonFunctionalRequirements: [{ id: "NFR-001", title: "string", description: "string", source: "string optional" }],
        businessRules: [{ id: "RULE-001", title: "string", description: "string", source: "string optional" }],
        userRoles: ["string"],
        salesforceObjects: [{ objectApiName: "string", fields: ["string"], notes: "string optional" }],
        integrations: [{ id: "INT-001", title: "string", description: "string", source: "string optional" }],
        technicalConstraints: [{ id: "TC-001", title: "string", description: "string", source: "string optional" }],
        missingInformation: ["string"],
        clarificationQuestions: ["string"],
        assumptions: ["string"],
      },
      null,
      2,
    ),
  ]
    .filter((line) => line !== "")
    .join("\n");

  return { system: REQUIREMENT_SYSTEM, user };
}

export function buildUserStoryPrompt(input: {
  projectName: string;
  projectPrompt: string;
  analysisJson: string;
}): { system: string; user: string } {
  const user = [
    `Project name: ${input.projectName}`,
    "",
    "Project prompt:",
    input.projectPrompt,
    "",
    "Validated requirement analysis JSON:",
    input.analysisJson,
    "",
    "Generate structured user stories covering evidenced functional requirements.",
    "Number storyId values sequentially starting at US-001.",
    "Set feature to a short (2-5 word) name for the capability the story belongs to. Reuse the exact same feature name for related stories.",
    "If a requirement is too ambiguous to implement, do not invent a story; add an assumption instead.",
    "",
    "Required JSON schema:",
    JSON.stringify(
      {
        stories: [
          {
            storyId: "US-001",
            feature: "string",
            title: "string",
            description: "string",
            userRole: "string",
            statement: "As a [user role], I want [functionality], so that [business benefit].",
            acceptanceCriteria: ["string"],
            priority: USER_STORY_PRIORITIES.join(" | "),
            relatedRequirements: ["BR-001"],
            dependencies: ["string"],
            salesforceComponents: ["string"],
            assumptions: ["string"],
          },
        ],
      },
      null,
      2,
    ),
  ].join("\n");

  return { system: STORY_SYSTEM, user };
}

export function parseRequirementAnalysisResponse(text: string): RequirementAnalysisResult {
  const parsed = requirementAnalysisSchema.safeParse(extractJsonPayload(text));
  if (!parsed.success) {
    throw new AppError(
      "AI response did not match the required requirement analysis schema",
      502,
    );
  }
  return parsed.data;
}

export function parseUserStoryResponse(text: string): GeneratedUserStory[] {
  const parsed = userStoryResponseSchema.safeParse(extractJsonPayload(text));
  if (!parsed.success) {
    throw new AppError(
      "AI response did not match the required user story schema",
      502,
    );
  }
  return parsed.data.stories;
}

export function mergeRequirementAnalyses(
  parts: RequirementAnalysisResult[],
): RequirementAnalysisResult {
  const merged: RequirementAnalysisResult = {
    businessRequirements: [],
    functionalRequirements: [],
    nonFunctionalRequirements: [],
    businessRules: [],
    userRoles: [],
    salesforceObjects: [],
    integrations: [],
    technicalConstraints: [],
    missingInformation: [],
    clarificationQuestions: [],
    assumptions: [],
  };

  const seen = {
    businessRequirements: new Set<string>(),
    functionalRequirements: new Set<string>(),
    nonFunctionalRequirements: new Set<string>(),
    businessRules: new Set<string>(),
    integrations: new Set<string>(),
    technicalConstraints: new Set<string>(),
    userRoles: new Set<string>(),
    salesforceObjects: new Set<string>(),
    missingInformation: new Set<string>(),
    clarificationQuestions: new Set<string>(),
    assumptions: new Set<string>(),
  };

  const pushUniqueItems = (
    target: RequirementAnalysisResult["businessRequirements"],
    source: RequirementAnalysisResult["businessRequirements"],
    bucket: Set<string>,
  ) => {
    for (const item of source) {
      const key = item.title.trim().toLowerCase();
      if (bucket.has(key)) {
        continue;
      }
      bucket.add(key);
      target.push(item);
    }
  };

  for (const part of parts) {
    pushUniqueItems(merged.businessRequirements, part.businessRequirements, seen.businessRequirements);
    pushUniqueItems(merged.functionalRequirements, part.functionalRequirements, seen.functionalRequirements);
    pushUniqueItems(
      merged.nonFunctionalRequirements,
      part.nonFunctionalRequirements,
      seen.nonFunctionalRequirements,
    );
    pushUniqueItems(merged.businessRules, part.businessRules, seen.businessRules);
    pushUniqueItems(merged.integrations, part.integrations, seen.integrations);
    pushUniqueItems(
      merged.technicalConstraints,
      part.technicalConstraints,
      seen.technicalConstraints,
    );
    for (const role of part.userRoles) {
      const key = role.trim().toLowerCase();
      if (!seen.userRoles.has(key)) {
        seen.userRoles.add(key);
        merged.userRoles.push(role);
      }
    }
    for (const objectHint of part.salesforceObjects) {
      const key = objectHint.objectApiName.trim().toLowerCase();
      if (!seen.salesforceObjects.has(key)) {
        seen.salesforceObjects.add(key);
        merged.salesforceObjects.push(objectHint);
      }
    }
    for (const item of part.missingInformation) {
      const key = item.trim().toLowerCase();
      if (!seen.missingInformation.has(key)) {
        seen.missingInformation.add(key);
        merged.missingInformation.push(item);
      }
    }
    for (const item of part.clarificationQuestions) {
      const key = item.trim().toLowerCase();
      if (!seen.clarificationQuestions.has(key)) {
        seen.clarificationQuestions.add(key);
        merged.clarificationQuestions.push(item);
      }
    }
    for (const item of part.assumptions) {
      const key = item.trim().toLowerCase();
      if (!seen.assumptions.has(key)) {
        seen.assumptions.add(key);
        merged.assumptions.push(item);
      }
    }
  }

  return merged;
}
