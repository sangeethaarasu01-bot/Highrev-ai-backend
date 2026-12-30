import { z } from "zod";
import type { ClaudeClient } from "../../organization-analysis/claude.client.js";
import type { SalesforceComponentMapping } from "../../project-analysis/technical-design.types.js";
import type { GeneratedFile, GeneratorContext } from "../code-generation.types.js";
import { generatorList, parseGeneratorJson, pick, pickDependencies, pickName, pickNotes, pickSource } from "../generation-parse.js";
import {
  apexClassMetaXml,
  apexTriggerMetaXml,
  assertApexApiName,
  fileNameFor,
  packagePathFor,
  reuseStub,
} from "../salesforce-paths.js";
import type { ArtifactAction } from "../code-generation.types.js";

function apexKind(kind: string | undefined, source: string | undefined) {
  const hint = (kind ?? "").toLowerCase();
  const code = source ?? "";
  if (/^\s*trigger\s+\w+\s+on\s/im.test(code)) return "apex_trigger";
  if (hint.includes("trigger") && !/\bclass\s+\w+/i.test(code)) return "apex_trigger";
  if (hint.includes("test") || /^\s*@istest/im.test(code)) return "apex_test";
  return source || hint ? "apex_class" : undefined;
}

const apexResponseSchema = generatorList(
  "files",
  ["classes", "apex", "components"],
  z.object({
    apiName: z.string().min(1).max(80),
    kind: z.enum(["apex_class", "apex_trigger", "apex_test"]),
    source: z.string().min(1).max(200_000),
    dependencies: z.array(z.string()),
    notes: z.string().optional(),
  }),
  40,
  (item) => {
    const source = pickSource(item, "source", "code", "content", "body");
    return {
      apiName: pickName(item, "apiName", "name", "fileName"),
      kind: apexKind(pick(item, "kind", "type"), source),
      source,
      dependencies: pickDependencies(item),
      notes: pickNotes(item, "notes", "description"),
    };
  },
);

const SYSTEM = [
  "You generate Salesforce Apex source only. No markdown.",
  "Follow Salesforce naming rules. Classes and triggers start with a letter and use alphanumeric or underscore characters.",
  "Include a test class for each new Apex class. Tests must use @IsTest.",
  "Keep the requested apiName exactly. Class names are at most 40 characters. Write compact, multi-line code that covers only the requirements, with @AuraEnabled static methods when an LWC in the design calls the class.",
  "Do not invent existing org components. Do not deploy. Do not include destructive DML against production data.",
  "Return ONLY JSON: { files: [{ apiName, kind (apex_class|apex_trigger|apex_test), source, dependencies[], notes? }] }.",
].join(" ");

export async function generateApexArtifacts(input: {
  client: ClaudeClient;
  context: GeneratorContext;
  components: SalesforceComponentMapping[];
  actions: Map<string, ArtifactAction>;
}): Promise<GeneratedFile[]> {
  const needed = input.components.filter((item) => input.actions.get(item.apiName) !== "reuse");
  const reused = input.components.filter((item) => input.actions.get(item.apiName) === "reuse");
  const files: GeneratedFile[] = reused.map((component) => ({
    category: "apex",
    kind: component.componentType === "apex_trigger" ? "apex_trigger" : "apex_class",
    apiName: component.apiName,
    fileName: fileNameFor(
      component.componentType === "apex_trigger" ? "apex_trigger" : "apex_class",
      component.apiName,
    ),
    packagePath: packagePathFor({
      kind: component.componentType === "apex_trigger" ? "apex_trigger" : "apex_class",
      apiName: component.apiName,
    }),
    language: "apex",
    content: reuseStub("apex"),
    action: "reuse",
    dependencies: [],
    notes: "Existing Apex component is reused. Original org source was not overwritten.",
  }));

  if (needed.length === 0) {
    return files;
  }

  const prompt = [
    `Project: ${input.context.projectName}`,
    input.context.projectPrompt,
    "Approved user story JSON:",
    input.context.storyJson,
    "Approved technical design JSON:",
    input.context.designJson,
    "Salesforce inventory JSON:",
    input.context.inventoryJson,
    input.context.existingSourceJson
      ? `Existing Apex source (preserve and propose additive changes only):\n${input.context.existingSourceJson}`
      : "",
    "Generate Apex only for these components:",
    JSON.stringify(
      needed.map((item) => ({
        apiName: item.apiName,
        componentType: item.componentType,
        action: input.actions.get(item.apiName),
        rationale: item.rationale,
      })),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = parseGeneratorJson(
    await input.client.completeJson({ system: SYSTEM, user: prompt, maxTokens: 12_000 }),
    apexResponseSchema,
    "Apex generation",
  );

  for (const file of parsed.files!) {
    const apiName = assertApexApiName(file.apiName);
    const action = input.actions.get(apiName) ?? "create";
    if (action === "reuse") {
      continue;
    }
    const kind = file.kind;
    files.push({
      category: "apex",
      kind,
      apiName,
      fileName: fileNameFor(kind, apiName),
      packagePath: packagePathFor({ kind, apiName }),
      language: "apex",
      content: file.source,
      action,
      dependencies: file.dependencies ?? [],
      notes: file.notes,
    });
    if (kind === "apex_class" || kind === "apex_test") {
      files.push({
        category: "apex",
        kind: "apex_meta",
        apiName,
        fileName: fileNameFor("apex_meta", apiName),
        packagePath: packagePathFor({ kind: "apex_meta", apiName }),
        language: "xml",
        content: apexClassMetaXml(apiName, input.context.apiVersion),
        action,
        dependencies: [apiName],
      });
    }
    if (kind === "apex_trigger") {
      files.push({
        category: "apex",
        kind: "apex_meta",
        apiName,
        fileName: `${apiName}.trigger-meta.xml`,
        packagePath: `force-app/main/default/triggers/${apiName}.trigger-meta.xml`,
        language: "xml",
        content: apexTriggerMetaXml(input.context.apiVersion),
        action,
        dependencies: [apiName],
      });
    }
  }

  return files;
}
