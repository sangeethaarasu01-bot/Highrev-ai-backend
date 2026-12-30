import { createHash } from "node:crypto";
import type { ArtifactKind, GeneratedFile } from "../code-generation/code-generation.types.js";
import {
  buildPackageXml,
  componentKey,
  componentOf,
  deployableFiles,
  manifestComponents,
  type ManifestComponent,
} from "../code-generation/package-xml.js";
import { apexClassMetaXml, apexTriggerMetaXml, lwcMetaXml } from "../code-generation/salesforce-paths.js";
import { createStoreZip } from "../code-generation/zip-store.js";
import type { DeploymentProblem } from "./deployment.types.js";
import { child, childText, METADATA_NS, parseXml, XmlError, type XmlNode } from "./xml.js";

export type SourceFile = Pick<
  GeneratedFile,
  "kind" | "apiName" | "parentObjectApiName" | "fileName" | "packagePath" | "language" | "content" | "action"
> & { id: string; status: string };

export type DeploymentPackage = {
  packageXml: string;
  components: Array<ManifestComponent & { modifies: boolean }>;
  tests: string[];
  fingerprint: string;
  problems: DeploymentProblem[];
  zip: Buffer;
  /** Finds the generated file behind a Metadata API path or component name. */
  locate: (fileName: string | undefined, component: string | undefined) => SourceFile | undefined;
};

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const DECLARATION = `<?xml version="1.0" encoding="UTF-8"?>`;

type Parsed = { source: string; root: XmlNode };

const raw = (doc: Parsed, node: XmlNode) => doc.source.slice(node.start, node.end);

/** Salesforce expects fullName first and the other elements in alphabetical order. */
function ordered(doc: Parsed, extra: Array<{ name: string; xml: string }> = [], drop: string[] = []) {
  return [
    ...doc.root.children
      .filter((node) => !drop.includes(node.name))
      .map((node) => ({ name: node.name, xml: raw(doc, node) })),
    ...extra,
  ]
    .sort((a, b) => {
      if (a.name === b.name) return 0;
      if (a.name === "fullName") return -1;
      if (b.name === "fullName") return 1;
      return a.name < b.name ? -1 : 1;
    })
    .map((item) => `    ${item.xml}`)
    .join("\n");
}

function serialize(doc: Parsed, name: string, extra?: Array<{ name: string; xml: string }>, drop?: string[]) {
  const attrs = Object.entries({ xmlns: METADATA_NS, ...doc.root.attrs })
    .map(([key, value]) => ` ${key}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`)
    .join("");
  return `${DECLARATION}\n<${name}${attrs}>\n${ordered(doc, extra, drop)}\n</${name}>\n`;
}

/** Blanks comments and string literals so structural checks only see code. */
function apexCode(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'/g, (match) =>
    match.replace(/[^\n]/g, " "),
  );
}

function unbalancedBrace(code: string): number | undefined {
  const open: number[] = [];
  let line = 1;
  for (const char of code) {
    if (char === "\n") line += 1;
    else if (char === "{") open.push(line);
    else if (char === "}" && open.pop() === undefined) return line;
  }
  return open.at(-1);
}

/** Test data factories are marked @isTest too but have nothing to run. */
function isTestClass(code: string) {
  const start = code.search(/\bclass\b/i);
  if (start < 0 || !/@\s*istest\b/i.test(code.slice(0, start))) return false;
  return /@\s*istest\b|\btestmethod\b/i.test(code.slice(start));
}

export function buildDeploymentPackage(all: SourceFile[], apiVersion: string): DeploymentPackage {
  const files = deployableFiles(all).sort((a, b) => a.packagePath.localeCompare(b.packagePath));
  const packageXml = buildPackageXml(files, apiVersion);
  const problems: DeploymentProblem[] = [];
  const entries = new Map<string, string>();
  const byPath = new Map<string, SourceFile>();
  const byComponent = new Map<string, SourceFile>();
  const tests: string[] = [];

  const report = (file: SourceFile, message: string, line?: number) =>
    problems.push({ component: componentOf(file).member, message, artifactId: file.id, ...(line ? { line } : {}) });
  const add = (path: string, content: string, file: SourceFile) => {
    entries.set(path, content);
    byPath.set(path.toLowerCase(), file);
  };

  function parse(file: SourceFile, expected: string): Parsed | undefined {
    try {
      const root = parseXml(file.content);
      if (root.name !== expected) {
        report(file, `The root element must be <${expected}> but is <${root.name}>.`);
        return undefined;
      }
      if (root.attrs.xmlns && root.attrs.xmlns !== METADATA_NS) {
        report(file, `The root element must use xmlns="${METADATA_NS}".`);
        return undefined;
      }
      return { source: file.content, root };
    } catch (error) {
      if (!(error instanceof XmlError)) throw error;
      report(file, `Invalid XML in ${file.fileName}: ${error.message}`, error.line);
      return undefined;
    }
  }

  const groups = new Map<string, SourceFile[]>();
  for (const file of files) {
    const key = componentKey(file);
    groups.set(key, [...(groups.get(key) ?? []), file]);
  }

  const objects = new Map<
    string,
    { name: string; file: SourceFile; doc?: Parsed; extra: Array<{ name: string; xml: string }> }
  >();
  const objectFor = (name: string, file: SourceFile) => {
    const key = name.toLowerCase();
    const entry = objects.get(key) ?? { name, file, extra: [] };
    objects.set(key, entry);
    return entry;
  };

  for (const group of groups.values()) {
    const find = (...kinds: ArtifactKind[]) => group.find((file) => kinds.includes(file.kind));
    const main = group.find((file) => file.kind !== "apex_meta" && file.kind !== "lwc_css") ?? group[0]!;
    const { type, member } = componentOf(main);
    const name = main.apiName;
    byComponent.set(member.toLowerCase(), find("lwc_js") ?? main);

    if (!SAFE_NAME.test(name) || (main.parentObjectApiName && !SAFE_NAME.test(main.parentObjectApiName))) {
      report(main, `"${member}" is not a valid Salesforce API name.`);
      continue;
    }

    if (type === "ApexClass" || type === "ApexTrigger") {
      const isTrigger = type === "ApexTrigger";
      const body = find("apex_class", "apex_test", "apex_trigger");
      if (!body) {
        report(main, `${main.fileName} has no matching source file.`);
        continue;
      }
      const code = apexCode(body.content);
      const declared = new RegExp(`\\b(?:${isTrigger ? "trigger" : "class|interface|enum"})\\s+${name}\\b`, "i");
      if (!declared.test(code)) {
        report(body, `${body.fileName} must declare ${isTrigger ? "trigger" : "class"} ${name}.`);
      }
      const brace = unbalancedBrace(code);
      if (brace) report(body, `Unbalanced braces in ${body.fileName}.`, brace);
      if (!isTrigger && isTestClass(code)) tests.push(name);

      const path = isTrigger ? `triggers/${name}.trigger` : `classes/${name}.cls`;
      add(path, body.content, body);
      const meta = find("apex_meta");
      if (meta) {
        const doc = parse(meta, type);
        if (doc) add(`${path}-meta.xml`, serialize(doc, type), meta);
      } else {
        add(`${path}-meta.xml`, isTrigger ? apexTriggerMetaXml(apiVersion) : apexClassMetaXml(name, apiVersion), body);
      }
    } else if (type === "LightningComponentBundle") {
      const js = find("lwc_js");
      if (!js) {
        report(main, `The ${name} component is missing ${name}.js.`);
        continue;
      }
      for (const file of group) {
        const ext = { lwc_js: "js", lwc_html: "html", lwc_css: "css", lwc_xml: "js-meta.xml" }[
          file.kind as "lwc_js"
        ];
        const path = `lwc/${name}/${name}.${ext}`;
        if (file.kind === "lwc_xml") {
          const doc = parse(file, type);
          if (doc) add(path, serialize(doc, type), file);
        } else {
          add(path, file.content, file);
        }
      }
      if (!find("lwc_xml")) add(`lwc/${name}/${name}.js-meta.xml`, lwcMetaXml(name, apiVersion), js);
    } else if (type === "Flow") {
      const doc = parse(main, type);
      if (doc) add(`flows/${name}.flow`, serialize(doc, type), main);
    } else if (type === "PermissionSet") {
      const doc = parse(main, type);
      if (doc) add(`permissionsets/${name}.permissionset`, serialize(doc, type), main);
    } else if (type === "CustomObject") {
      const doc = parse(main, type);
      if (doc) Object.assign(objectFor(name, main), { doc, file: main });
    } else {
      const parent = main.parentObjectApiName;
      if (!parent) {
        report(main, `${name} has no parent object.`);
        continue;
      }
      const doc = parse(main, type);
      if (!doc) continue;
      const declared = childText(doc.root, "fullName");
      if (declared && declared.toLowerCase() !== name.toLowerCase() && declared.toLowerCase() !== member.toLowerCase()) {
        report(main, `<fullName> in ${main.fileName} must be ${name} but is ${declared}.`);
        continue;
      }
      const tag = type === "CustomField" ? "fields" : "validationRules";
      const inner = ordered(doc, [{ name: "fullName", xml: `<fullName>${name}</fullName>` }], ["fullName"]);
      objectFor(parent, main).extra.push({
        name: tag,
        xml: `<${tag}>\n${inner.replace(/^/gm, "    ")}\n    </${tag}>`,
      });
    }
  }

  for (const { name, file, doc, extra } of objects.values()) {
    const base = doc ?? { source: "", root: parseXml("<CustomObject/>") };
    const merged = new Set(extra.map((item) => `${item.name}:${/<fullName>(.*?)<\/fullName>/.exec(item.xml)?.[1]}`.toLowerCase()));
    const kept = {
      ...base,
      root: {
        ...base.root,
        children: base.root.children.filter(
          (node) => !(child(node, "fullName") && merged.has(`${node.name}:${childText(node, "fullName")}`.toLowerCase())),
        ),
      },
    };
    add(`objects/${name}.object`, serialize(kept, "CustomObject", extra, ["fullName"]), file);
  }

  const fingerprint = createHash("sha256")
    .update(JSON.stringify([apiVersion, files.map((file) => [file.id, file.packagePath, file.content])]))
    .digest("hex");
  const modified = new Set(files.filter((file) => file.action === "propose_change").map(componentKey));

  return {
    packageXml,
    components: manifestComponents(files).map((item) => ({
      ...item,
      modifies: modified.has(`${item.type}:${item.member}`.toLowerCase()),
    })),
    tests,
    fingerprint,
    problems,
    zip: createStoreZip([
      { path: "package.xml", content: packageXml },
      ...[...entries].map(([path, content]) => ({ path, content })),
    ]),
    locate(fileName, component) {
      const path = fileName?.toLowerCase().replace(/^zip\//, "");
      const direct = path && !path.startsWith("objects/") ? byPath.get(path) : undefined;
      return direct ?? (component ? byComponent.get(component.toLowerCase()) : undefined) ?? (path ? byPath.get(path) : undefined);
    },
  };
}
