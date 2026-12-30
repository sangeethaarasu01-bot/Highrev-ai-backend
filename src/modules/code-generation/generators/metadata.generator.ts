import { z } from "zod";
import type { ClaudeClient } from "../../organization-analysis/claude.client.js";
import type { SalesforceComponentMapping } from "../../project-analysis/technical-design.types.js";
import type { ArtifactAction, ArtifactKind, GeneratedFile, GeneratorContext } from "../code-generation.types.js";
import { parseGeneratorJson } from "../generation-parse.js";
import { assertMetadataApiName, fileNameFor, packagePathFor, reuseStub } from "../salesforce-paths.js";

const metadataResponseSchema = z.object({
  files: z
    .array(
      z.object({
        kind: z.enum(["custom_object", "custom_field", "validation_rule", "permission_set"]),
        apiName: z.string().min(1).max(80),
        parentObjectApiName: z.string().min(1).max(80).optional(),
        xml: z.string().min(20).max(80_000),
        dependencies: z.array(z.string().min(1).max(255)).max(40).default([]),
        notes: z.string().max(2000).optional(),
      }),
    )
    .max(40),
});

const SYSTEM = [
  "You generate Salesforce metadata XML for custom objects, custom fields, validation rules, and permission sets only.",
  "Custom objects and fields that are new must use the __c suffix.",
  "XML must be well-formed and use the Metadata API namespace.",
  "Do not generate Apex, LWC, or Flow. Do not invent existing org metadata.",
  "Return ONLY JSON: { files: [{ kind, apiName, parentObjectApiName?, xml, dependencies[], notes? }] }.",
].join(" ");

function kindForComponent(
  componentType: SalesforceComponentMapping["componentType"],
): ArtifactKind | null {
  if (componentType === "custom_object") return "custom_object";
  if (componentType === "new_field") return "custom_field";
  if (componentType === "validation_rule") return "validation_rule";
  if (componentType === "permission_set") return "permission_set";
  return null;
}

export async function generateMetadataArtifacts(input: {
  client: ClaudeClient;
  context: GeneratorContext;
  components: SalesforceComponentMapping[];
  actions: Map<string, ArtifactAction>;
}): Promise<GeneratedFile[]> {
  const reused = input.components.filter((item) => input.actions.get(item.apiName) === "reuse");
  const needed = input.components.filter((item) => input.actions.get(item.apiName) !== "reuse");
  const files: GeneratedFile[] = [];

  for (const component of reused) {
    const kind = kindForComponent(component.componentType);
    if (!kind) continue;
    files.push({
      category: "metadata",
      kind,
      apiName: component.apiName,
      parentObjectApiName: component.parentObjectApiName,
      fileName: fileNameFor(kind, component.apiName),
      packagePath: packagePathFor({
        kind,
        apiName: component.apiName,
        parentObjectApiName: component.parentObjectApiName,
      }),
      language: "xml",
      content: reuseStub("xml"),
      action: "reuse",
      dependencies: [],
      notes: "Existing metadata is reused. Original org component was not overwritten.",
    });
  }

  if (needed.length === 0) {
    return files;
  }

  const user = [
    `Project: ${input.context.projectName}`,
    input.context.projectPrompt,
    "Approved user story JSON:",
    input.context.storyJson,
    "Approved technical design JSON:",
    input.context.designJson,
    "Salesforce inventory JSON:",
    input.context.inventoryJson,
    "Generate Salesforce metadata XML only for:",
    JSON.stringify(
      needed.map((item) => ({
        apiName: item.apiName,
        componentType: item.componentType,
        parentObjectApiName: item.parentObjectApiName,
        action: input.actions.get(item.apiName),
        rationale: item.rationale,
      })),
    ),
  ].join("\n\n");

  const parsed = parseGeneratorJson(
    await input.client.completeJson({ system: SYSTEM, user, maxTokens: 12_000 }),
    metadataResponseSchema,
    "Salesforce metadata generation",
  );

  for (const file of parsed.files) {
    const apiName = assertMetadataApiName(file.apiName);
    const action = input.actions.get(apiName) ?? "create";
    if (action === "reuse") {
      continue;
    }
    if (!file.xml.includes("<?xml") && !file.xml.includes("<")) {
      throw new Error(`Generated ${file.kind} XML is invalid`);
    }
    files.push({
      category: "metadata",
      kind: file.kind,
      apiName,
      parentObjectApiName: file.parentObjectApiName,
      fileName: fileNameFor(file.kind, apiName),
      packagePath: packagePathFor({
        kind: file.kind,
        apiName,
        parentObjectApiName: file.parentObjectApiName,
      }),
      language: "xml",
      content: file.xml,
      action,
      dependencies: file.dependencies ?? [],
      notes: file.notes,
    });
  }

  return files;
}
