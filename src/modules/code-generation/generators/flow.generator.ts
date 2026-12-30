import { z } from "zod";
import { AppError } from "../../../middleware/error-handler.js";
import type { ClaudeClient } from "../../organization-analysis/claude.client.js";
import type { SalesforceComponentMapping } from "../../project-analysis/technical-design.types.js";
import type { ArtifactAction, GeneratedFile, GeneratorContext } from "../code-generation.types.js";
import { generatorList, matchComponent, parseGeneratorJson, pick, pickDependencies, pickName, pickNotes, pickSource } from "../generation-parse.js";
import { assertMetadataApiName, fileNameFor, packagePathFor, reuseStub } from "../salesforce-paths.js";

const flowResponseSchema = generatorList(
  "flows",
  ["files", "components"],
  z.object({
    apiName: z.string().min(1).max(80),
    xml: z.string().min(20).max(200_000),
    description: z.string().optional(),
    triggerObject: z.string().optional(),
    triggerType: z.string().optional(),
    dependencies: z.array(z.string()),
  }),
  10,
  (item) => ({
    apiName: pickName(item, "apiName", "name", "developerName", "fileName"),
    xml: pickSource(item, "xml", "content", "source", "metadata"),
    description: pickNotes(item, "description", "notes"),
    triggerObject: pick(item, "triggerObject")?.slice(0, 80),
    triggerType: pick(item, "triggerType")?.slice(0, 80),
    dependencies: pickDependencies(item),
  }),
);

const FLOW_EXAMPLE = [
  '<Flow xmlns="http://soap.sforce.com/2006/04/metadata"><apiVersion>59.0</apiVersion><description>...</description>',
  "<interviewLabel>Example {!$Flow.CurrentDateTime}</interviewLabel><label>Example</label><processType>AutoLaunchedFlow</processType>",
  "<recordUpdates><name>Update_Record</name><label>Update Record</label><locationX>176</locationX><locationY>300</locationY>",
  "<inputAssignments><field>Description</field><value><stringValue>Updated</stringValue></value></inputAssignments><inputReference>$Record</inputReference></recordUpdates>",
  "<start><locationX>50</locationX><locationY>0</locationY><connector><targetReference>Update_Record</targetReference></connector>",
  "<object>Account</object><recordTriggerType>Create</recordTriggerType><triggerType>RecordBeforeSave</triggerType></start><status>Draft</status></Flow>",
].join("");

const SYSTEM = [
  "You generate Salesforce Flow metadata XML only.",
  'XML must start with <?xml, have a <Flow xmlns="http://soap.sforce.com/2006/04/metadata"> root, and be deployable through the Metadata API.',
  "Include apiVersion, interviewLabel, label, processType, and status Draft. Every connector must target an element that exists.",
  "Keep the requested apiName exactly and keep each flow small. Record-triggered flows use processType AutoLaunchedFlow, with object, recordTriggerType, and triggerType inside <start>. Screen flows use processType Flow.",
  "Values use stringValue, numberValue, booleanValue, dateValue, or elementReference. Put calculations in a <formulas> element.",
  `Follow this structure: ${FLOW_EXAMPLE}`,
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

  const flows = parsed.flows!;
  for (const flow of flows) {
    const apiName = assertMetadataApiName(
      matchComponent(flow.apiName, needed, flows.length === 1)?.apiName ?? flow.apiName,
    );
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
      content: flow.xml.replace(
        /<apiVersion>([\d.]+)<\/apiVersion>/,
        (tag, version: string) =>
          Number(version) > Number(input.context.apiVersion) ? `<apiVersion>${input.context.apiVersion}</apiVersion>` : tag,
      ),
      action,
      dependencies: flow.dependencies ?? [],
      notes: [flow.description, flow.triggerObject, flow.triggerType].filter(Boolean).join(" · "),
    });
  }

  return files;
}
