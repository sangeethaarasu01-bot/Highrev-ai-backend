import { z } from "zod";
import { AppError } from "../../../middleware/error-handler.js";
import type { ClaudeClient } from "../../organization-analysis/claude.client.js";
import type { SalesforceComponentMapping } from "../../project-analysis/technical-design.types.js";
import type { ArtifactAction, GeneratedFile, GeneratorContext } from "../code-generation.types.js";
import { parseGeneratorJson } from "../generation-parse.js";
import { assertMetadataApiName, fileNameFor, packagePathFor, reuseStub } from "../salesforce-paths.js";

const flowResponseSchema = z.object({
  flows: z
    .array(
      z.object({
        apiName: z.string().min(1).max(80),
        xml: z.string().min(20).max(200_000),
        description: z.string().max(4000).optional(),
        triggerObject: z.string().max(80).optional(),
        triggerType: z.string().max(80).optional(),
        dependencies: z.array(z.string().min(1).max(255)).max(40).default([]),
      }),
    )
    .max(10),
});

const SYSTEM = [
  "You generate Salesforce Flow metadata XML only.",
  "XML must start with <?xml and use the Flow metadata namespace.",
  "Include a description, start element, and trigger configuration when the design requires a record-triggered or screen flow.",
  "Do not invent existing org flows. Return ONLY JSON: { flows: [{ apiName, xml, description?, triggerObject?, triggerType?, dependencies[] }] }.",
].join(" ");

export async function generateFlowArtifacts(input: {
  client: ClaudeClient;
  context: GeneratorContext;
  components: SalesforceComponentMapping[];
  actions: Map<string, ArtifactAction>;
}): Promise<GeneratedFile[]> {
  const reused = input.components.filter((item) => input.actions.get(item.apiName) === "reuse");
  const needed = input.components.filter((item) => input.actions.get(item.apiName) !== "reuse");
  const files: GeneratedFile[] = reused.map((component) => ({
    category: "flow",
    kind: "flow_xml",
    apiName: component.apiName,
    fileName: fileNameFor("flow_xml", component.apiName),
    packagePath: packagePathFor({ kind: "flow_xml", apiName: component.apiName }),
    language: "xml",
    content: reuseStub("xml"),
    action: "reuse",
    dependencies: [],
    notes: "Existing Flow is reused. Original XML was not overwritten.",
  }));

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
    "Generate Flow XML only for:",
    JSON.stringify(
      needed.map((item) => ({
        apiName: item.apiName,
        componentType: item.componentType,
        action: input.actions.get(item.apiName),
        rationale: item.rationale,
      })),
    ),
  ].join("\n\n");

  const parsed = parseGeneratorJson(
    await input.client.completeJson({ system: SYSTEM, user, maxTokens: 12_000 }),
    flowResponseSchema,
    "Flow generation",
  );

  for (const flow of parsed.flows) {
    const apiName = assertMetadataApiName(flow.apiName);
    const action = input.actions.get(apiName) ?? "create";
    if (action === "reuse") {
      continue;
    }
    if (!flow.xml.includes("<Flow") && !flow.xml.includes("<flow")) {
      throw new AppError("Generated Flow XML is missing a Flow root element", 502);
    }
    files.push({
      category: "flow",
      kind: "flow_xml",
      apiName,
      fileName: fileNameFor("flow_xml", apiName),
      packagePath: packagePathFor({ kind: "flow_xml", apiName }),
      language: "xml",
      content: flow.xml,
      action,
      dependencies: flow.dependencies ?? [],
      notes: [flow.description, flow.triggerObject, flow.triggerType].filter(Boolean).join(" · "),
    });
  }

  return files;
}
