import { z } from "zod";
import type { ClaudeClient } from "../../organization-analysis/claude.client.js";
import type { SalesforceComponentMapping } from "../../project-analysis/technical-design.types.js";
import type { ArtifactAction, GeneratedFile, GeneratorContext } from "../code-generation.types.js";
import { generatorList, matchComponent, parseGeneratorJson, pickDependencies, pickName, pickNotes, pickSource } from "../generation-parse.js";
import { parseXml } from "../../deployment/xml.js";
import { assertLwcApiName, fileNameFor, lwcMetaXml, packagePathFor, reuseStub } from "../salesforce-paths.js";

const lwcResponseSchema = generatorList(
  "bundles",
  ["files", "components", "lwcs", "lwc"],
  z.object({
    developerName: z.string().min(1).max(80),
    html: z.string().min(1).max(80_000),
    js: z.string().min(1).max(80_000),
    css: z.string().max(40_000),
    xml: z.string().max(20_000).optional(),
    dependencies: z.array(z.string()),
    notes: z.string().optional(),
  }),
  10,
  (item) => ({
    developerName: pickName(item, "developerName", "apiName", "name", "bundleName"),
    html: pickSource(item, "html", "template", "markup"),
    js: pickSource(item, "js", "javascript", "controller"),
    css: pickSource(item, "css", "styles", "style") ?? "",
    xml: pickSource(item, "xml", "meta", "metaXml", "jsMetaXml"),
    dependencies: pickDependencies(item),
    notes: pickNotes(item, "notes", "description"),
  }),
);

function isBundleMeta(xml: string | undefined): xml is string {
  if (!xml) return false;
  try {
    return parseXml(xml).name === "LightningComponentBundle";
  } catch {
    return false;
  }
}

const SYSTEM = [
  "You generate Salesforce Lightning Web Component source only.",
  "Bundle names must start with a lowercase letter.",
  "Keep the requested apiName exactly as developerName. Return compact HTML, JavaScript, and CSS that cover only the requirements. Do not invent existing org LWCs.",
  "HTML must have one <template> root and use LWC syntax such as onclick={handleClick} and value={name}. Use lightning base components. Format every file over multiple lines. The js-meta XML is added for you.",
  "Return ONLY JSON: { bundles: [{ developerName, html, js, css, dependencies[], notes? }] }.",
].join(" ");

export async function generateLwcArtifacts(input: {
  client: ClaudeClient;
  context: GeneratorContext;
  components: SalesforceComponentMapping[];
  actions: Map<string, ArtifactAction>;
}): Promise<GeneratedFile[]> {
  const reused = input.components.filter((item) => input.actions.get(item.apiName) === "reuse");
  const needed = input.components.filter((item) => input.actions.get(item.apiName) !== "reuse");
  const files: GeneratedFile[] = reused.flatMap((component) =>
    (["lwc_js"] as const).map((kind) => ({
      category: "lwc" as const,
      kind,
      apiName: component.apiName,
      fileName: fileNameFor(kind, component.apiName),
      packagePath: packagePathFor({ kind, apiName: component.apiName }),
      language: "javascript" as const,
      content: reuseStub("javascript"),
      action: "reuse" as const,
      dependencies: [],
      notes: "Existing LWC is reused. Original bundle was not overwritten.",
    })),
  );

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
    "Generate LWC bundles only for:",
    JSON.stringify(
      needed.map((item) => ({
        apiName: item.apiName,
        action: input.actions.get(item.apiName),
        rationale: item.rationale,
      })),
    ),
  ].join("\n\n");

  const parsed = parseGeneratorJson(
    await input.client.completeJson({ system: SYSTEM, user, maxTokens: 12_000 }),
    lwcResponseSchema,
    "LWC generation",
  );

  const bundles = parsed.bundles!;
  for (const bundle of bundles) {
    const apiName = assertLwcApiName(
      matchComponent(bundle.developerName, needed, bundles.length === 1)?.apiName ?? bundle.developerName,
    );
    const action = input.actions.get(apiName) ?? "create";
    if (action === "reuse") {
      continue;
    }
    const parts: GeneratedFile[] = [
      {
        category: "lwc",
        kind: "lwc_html",
        apiName,
        fileName: fileNameFor("lwc_html", apiName),
        packagePath: packagePathFor({ kind: "lwc_html", apiName }),
        language: "html",
        content: bundle.html,
        action,
        dependencies: bundle.dependencies ?? [],
        notes: bundle.notes,
      },
      {
        category: "lwc",
        kind: "lwc_js",
        apiName,
        fileName: fileNameFor("lwc_js", apiName),
        packagePath: packagePathFor({ kind: "lwc_js", apiName }),
        language: "javascript",
        content: bundle.js,
        action,
        dependencies: bundle.dependencies ?? [],
      },
      {
        category: "lwc",
        kind: "lwc_xml",
        apiName,
        fileName: fileNameFor("lwc_xml", apiName),
        packagePath: packagePathFor({ kind: "lwc_xml", apiName }),
        language: "xml",
        content: isBundleMeta(bundle.xml) ? bundle.xml : lwcMetaXml(apiName, input.context.apiVersion),
        action,
        dependencies: bundle.dependencies ?? [],
      },
    ];
    if (bundle.css?.trim()) {
      parts.push({
        category: "lwc",
        kind: "lwc_css",
        apiName,
        fileName: fileNameFor("lwc_css", apiName),
        packagePath: packagePathFor({ kind: "lwc_css", apiName }),
        language: "css",
        content: bundle.css,
        action,
        dependencies: bundle.dependencies ?? [],
      });
    }
    files.push(...parts);
  }

  return files;
}
