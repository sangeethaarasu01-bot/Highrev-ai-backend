import { randomUUID } from "node:crypto";
import { AppError } from "../../middleware/error-handler.js";
import { parseTechnicalDesignResponse } from "../project-analysis/technical-design.prompt.js";
import {
  SALESFORCE_COMPONENT_TYPES,
  type TechnicalDesignResult,
} from "../project-analysis/technical-design.types.js";
import type {
  ChatMessage,
  DataRecordSet,
  TestScenario,
  TestStatus,
  TestStep,
  WorkspaceSection,
} from "./story-workspace.types.js";

export const RECORD_LIMITS = { sets: 15, fields: 30, rows: 50, cell: 2000, name: 255, purpose: 2000 };
const MAX_SCENARIOS = 12;
const MAX_STEPS = 12;
const MAX_REPLY = 20_000;

type Json = Record<string, unknown>;
type Prompt = { system: string; user: string };

function asObject(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown, max: number): string {
  if (value === null || value === undefined) return "";
  const raw = typeof value === "object" ? JSON.stringify(value) : String(value);
  return raw.trim().slice(0, max);
}

/** Parses a JSON object even when string values contain Markdown code fences. */
export function parseAiObject(raw: string): Json {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  for (const candidate of [trimmed, start >= 0 && end > start ? trimmed.slice(start, end + 1) : ""]) {
    if (!candidate) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Json;
    } catch {
      // Try the next candidate.
    }
  }
  throw new AppError("AI response did not contain valid JSON. Please try again.", 502);
}

const RECORDS_SHAPE =
  "recordSets[{ objectApiName, purpose, fields[string], rows[[string, ...]] }] where each row has one value per field, in the same order";
const TESTS_SHAPE =
  "scenarios[{ title, category (ui|api), criteria, steps[{ title, description }] }]";

const RECORDS_RULES =
  "Create realistic sample Salesforce records for the objects this story needs, ordered so parent records come before child records. Use API names for objects and fields. Include required fields. Refer to parent records by their Name value. Use example.com for email addresses. Keep it to at most 6 objects and 5 rows each unless asked otherwise.";
const TESTS_RULES =
  "Cover every acceptance criterion. Use category ui for behavior a user sees in Salesforce and api for Apex, automation, validation, and integration behavior. Use at most 8 scenarios with 3 to 8 steps each. Each step description states the concrete action, data, and expected result.";

export function buildRecordsPrompt(context: string): Prompt {
  return {
    system: `You are a Salesforce consultant preparing test and seed data records for one user story. ${RECORDS_RULES} Return ONLY a JSON object.`,
    user: `${context}\n\nGenerate data records for this user story.\nReturn { note, ${RECORDS_SHAPE} }. note is one sentence explaining what the records are for. If the story needs no data records, return an empty recordSets array and explain why in note.`,
  };
}

export function buildTestsPrompt(context: string): Prompt {
  return {
    system: `You are a Salesforce QA engineer writing test scenarios for one user story. ${TESTS_RULES} Return ONLY a JSON object.`,
    user: `${context}\n\nGenerate test scenarios for this user story.\nReturn { ${TESTS_SHAPE} }.`,
  };
}

export function buildTestRunPrompt(context: string, scenarios: TestScenario[]): Prompt {
  const input = scenarios.map((scenario) => ({
    id: scenario.id,
    title: scenario.title,
    category: scenario.category,
    criteria: scenario.criteria,
    steps: scenario.steps.map(({ title, description }) => ({ title, description })),
  }));
  return {
    system:
      "You are a strict Salesforce QA reviewer. Statically evaluate each test scenario against the generated code and metadata provided. Trace the actual logic. Fail a step when the required behavior is missing, contradicts the criteria, or has a defect that would break it. Steps that only set up test data pass when the needed objects and fields exist. Cite the file or component that supports each verdict. Return ONLY a JSON object.",
    user: `${context}\n\nEvaluate these test scenarios:\n${JSON.stringify(input)}\n\nReturn { results[{ id, summary, steps[{ status (passed|failed), detail }] }] } with one result per scenario id and exactly one step result per step, in order. detail is one short sentence.`,
  };
}

export function buildDocumentPrompt(context: string): Prompt {
  return {
    system:
      "You are a Salesforce developer writing a plain-language summary of generated code for business and technical readers. Describe only what the provided files actually do. Do not invent components or steps. Return ONLY a JSON object.",
    user: `${context}\n\nWrite the summary document for this development output.\nReturn { "document": string } where document is Markdown with these sections: "## What was built" (a short overview), "## Components" (one bullet per component explaining its purpose), "## How it works", and "## What to do next" (numbered steps to validate, deploy, and set up or verify the result in Salesforce, such as assigning permissions or adding a component to a page).`,
  };
}

export function parseDocument(raw: string): string {
  const document = text(parseAiObject(raw).document, 30_000);
  if (!document) throw new AppError("AI response did not include a document. Please try again.", 502);
  return document;
}

const SECTION_LABEL: Record<WorkspaceSection, string> = {
  design: "solution design",
  code: "development output",
  records: "data records",
  tests: "test scenarios",
};

const CHANGE_SHAPE: Record<WorkspaceSection, string> = {
  design: `"changes": a partial solution design containing only the keys to update. Allowed keys: components[{ componentType (${SALESFORCE_COMPONENT_TYPES.join("|")}), apiName, parentObjectApiName?, existence (existing|proposed), reusable, rationale }], implementationApproach{ summary, whatNeedsToBeImplemented, componentsInvolved[], whyEachComponentIsRequired[], dependencies[], executionSequence[], technicalConsiderations[], securityConsiderations[], governorLimitConsiderations[], potentialRisks[] }, acceptanceCriteriaMappings[{ criterion, technicalImplementation, validationApproach, unmappedReason? }], missingInformation{ missingSalesforceFields[], unclearBusinessRules[], missingPermissions[], unclearAutomationConditions[], ambiguousRequirements[] }, assumptions[]. Any array you include replaces the whole array, so repeat the items to keep. Keep acceptance criteria text unchanged.`,
  code: `"changes": { files[{ fileName, content }] } where content is the complete updated source of an existing file. Files with action reuse cannot be changed. You cannot create new files, edit package.xml, or deploy; the user deploys with the "Deploy to Salesforce" button.`,
  records: `"changes": { ${RECORDS_SHAPE} } containing the complete updated list. ${RECORDS_RULES}`,
  tests: `"changes": { ${TESTS_SHAPE} } containing the complete updated list. Copy unchanged scenarios exactly so their results are kept. ${TESTS_RULES}`,
};

export function buildChatPrompt(input: {
  section: WorkspaceSection;
  context: string;
  history: ChatMessage[];
  message: string;
  lockedReason?: string;
}): Prompt {
  const label = SECTION_LABEL[input.section];
  const history = input.history
    .slice(-12)
    .map((item) => `${item.role === "user" ? "User" : "Assistant"}: ${item.content.slice(0, 4000)}`)
    .join("\n\n");
  return {
    system: [
      `You are a senior Salesforce architect assisting with the ${label} of one user story.`,
      "Answer from the provided context and say so when something is not covered.",
      "Write the reply in concise Markdown.",
      input.lockedReason
        ? `The ${label} is read-only: ${input.lockedReason} If the user asks for a change, explain that and do not apply it.`
        : `Only include changes when the user clearly asks you to modify the ${label}. For questions, omit changes.`,
      "Return ONLY a JSON object.",
    ].join(" "),
    user: [
      input.context,
      history ? `Conversation so far:\n${history}` : "",
      `User message:\n${input.message}`,
      input.lockedReason
        ? 'Return { "reply": string }.'
        : `Return { "reply": string, "changes"?: object }. ${CHANGE_SHAPE[input.section]}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

export function parseChatReply(raw: string) {
  const payload = parseAiObject(raw);
  const reply = text(payload.reply, MAX_REPLY);
  if (!reply) throw new AppError("AI response did not include a reply. Please try again.", 502);
  const changes = asObject(payload.changes);
  return { reply, changes: Object.keys(changes).length > 0 ? changes : undefined };
}

export function parseRecordSets(value: unknown): DataRecordSet[] {
  return asArray(value)
    .slice(0, RECORD_LIMITS.sets)
    .flatMap((item) => {
      const set = asObject(item);
      const objectApiName = text(set.objectApiName ?? set.object, RECORD_LIMITS.name);
      const rawRows = asArray(set.rows ?? set.records).slice(0, RECORD_LIMITS.rows);
      let fields = asArray(set.fields).map((field) => text(field, RECORD_LIMITS.name));
      if (fields.length === 0) fields = Object.keys(asObject(rawRows[0]));
      fields = [...new Set(fields.filter(Boolean))].slice(0, RECORD_LIMITS.fields);
      if (!objectApiName || fields.length === 0) return [];
      const rows = rawRows.map((row) =>
        fields.map((field, index) =>
          text(Array.isArray(row) ? row[index] : asObject(row)[field], RECORD_LIMITS.cell),
        ),
      );
      return [
        {
          id: randomUUID(),
          objectApiName,
          purpose: text(set.purpose, RECORD_LIMITS.purpose),
          fields,
          rows,
        },
      ];
    });
}

function scenarioKey(scenario: Pick<TestScenario, "title" | "category" | "criteria" | "steps">) {
  return JSON.stringify([
    scenario.title,
    scenario.category,
    scenario.criteria,
    scenario.steps.map((step) => [step.title, step.description]),
  ]);
}

/** Unchanged scenarios keep their id and results. */
export function parseScenarios(value: unknown, previous: TestScenario[] = []): TestScenario[] {
  const kept = new Map(previous.map((scenario) => [scenarioKey(scenario), scenario]));
  return asArray(value)
    .slice(0, MAX_SCENARIOS)
    .flatMap((item): TestScenario[] => {
      const raw = asObject(item);
      const title = text(raw.title, 300);
      const steps = asArray(raw.steps)
        .slice(0, MAX_STEPS)
        .map((entry): TestStep => {
          const step = typeof entry === "string" ? { title: entry, description: entry } : asObject(entry);
          const description = text(step.description, 2000);
          return {
            title: text(step.title, 200) || description.slice(0, 80),
            description,
            status: "not_run",
          };
        })
        .filter((step) => step.title);
      if (!title || steps.length === 0) return [];
      const next: TestScenario = {
        id: randomUUID(),
        title,
        category: /api|apex|integration|backend/i.test(text(raw.category, 40)) ? "api" : "ui",
        criteria: text(raw.criteria, 4000) || title,
        status: "not_run",
        steps,
      };
      const key = scenarioKey(next);
      const existing = kept.get(key);
      kept.delete(key);
      return [existing ?? next];
    });
}

function verdict(value: unknown): TestStatus {
  const status = text(value, 20).toLowerCase();
  if (status === "passed" || status === "pass") return "passed";
  if (status === "failed" || status === "fail") return "failed";
  throw new AppError("AI response did not include a valid test verdict. Please run the tests again.", 502);
}

export function applyTestResults(scenarios: TestScenario[], payload: Json): TestScenario[] {
  const results = new Map(asArray(payload.results).map((item) => [text(asObject(item).id, 100), asObject(item)]));
  const lastRunAt = new Date().toISOString();
  return scenarios.map((scenario) => {
    const result = results.get(scenario.id);
    const steps = asArray(result?.steps).map(asObject);
    if (!result || steps.length !== scenario.steps.length) {
      throw new AppError(`AI response had no complete result for "${scenario.title}". Please run the tests again.`, 502);
    }
    const evaluated = scenario.steps.map((step, index) => ({
      ...step,
      status: verdict(steps[index]!.status),
      detail: text(steps[index]!.detail, 2000) || undefined,
    }));
    return {
      ...scenario,
      steps: evaluated,
      status: evaluated.every((step) => step.status === "passed") ? "passed" : "failed",
      summary: text(result.summary, 2000) || undefined,
      lastRunAt,
    };
  });
}

function pick(source: unknown, keys: string[]): Json {
  const object = asObject(source);
  return Object.fromEntries(
    keys.filter((key) => object[key] !== undefined && object[key] !== null).map((key) => [key, object[key]]),
  );
}

export function mergeDesignChanges(current: TechnicalDesignResult, changes: Json) {
  const approach = pick(changes.implementationApproach, Object.keys(current.implementationApproach));
  const missing = pick(changes.missingInformation, Object.keys(current.missingInformation));
  const top = pick(changes, ["components", "acceptanceCriteriaMappings", "assumptions"]);
  if (Object.keys({ ...approach, ...missing, ...top }).length === 0) {
    throw new AppError("The suggested change did not match any part of the solution design.", 502);
  }
  const merged = {
    ...current,
    ...top,
    implementationApproach: { ...current.implementationApproach, ...approach },
    missingInformation: { ...current.missingInformation, ...missing },
  };
  return { merged: parseTechnicalDesignResponse(JSON.stringify(merged)), componentsChanged: "components" in top };
}

export function parseFileChanges(changes: Json) {
  return asArray(changes.files)
    .slice(0, 10)
    .map((item) => {
      const file = asObject(item);
      return {
        fileName: text(file.fileName ?? file.packagePath, 512),
        content: typeof file.content === "string" ? file.content : "",
      };
    })
    .filter((file) => file.fileName && file.content.trim());
}
