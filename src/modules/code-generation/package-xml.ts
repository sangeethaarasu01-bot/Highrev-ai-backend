import type { ArtifactKind, GeneratedFile } from "./code-generation.types.js";

export type ManifestFile = Pick<GeneratedFile, "kind" | "apiName" | "parentObjectApiName" | "action"> & {
  packagePath?: string;
  status?: string;
};

export type ManifestComponent = { type: string; member: string };

const TYPES: Record<ArtifactKind, string> = {
  apex_class: "ApexClass",
  apex_test: "ApexClass",
  apex_meta: "ApexClass",
  apex_trigger: "ApexTrigger",
  lwc_html: "LightningComponentBundle",
  lwc_js: "LightningComponentBundle",
  lwc_css: "LightningComponentBundle",
  lwc_xml: "LightningComponentBundle",
  flow_xml: "Flow",
  custom_object: "CustomObject",
  custom_field: "CustomField",
  validation_rule: "ValidationRule",
  permission_set: "PermissionSet",
};

/** The Metadata API component a file belongs to. */
export function componentOf(file: ManifestFile): ManifestComponent {
  if (file.kind === "apex_meta" && file.packagePath?.endsWith(".trigger-meta.xml")) {
    return { type: "ApexTrigger", member: file.apiName };
  }
  const type = TYPES[file.kind];
  const nested = file.kind === "custom_field" || file.kind === "validation_rule";
  return { type, member: nested ? `${file.parentObjectApiName ?? ""}.${file.apiName}` : file.apiName };
}

export const componentKey = (file: ManifestFile) => {
  const { type, member } = componentOf(file);
  return `${type}:${member}`.toLowerCase();
};

/** Files that ship. Reused components stay out, and rejecting one file excludes its whole component. */
export function deployableFiles<T extends ManifestFile>(files: T[]): T[] {
  const excluded = new Set(files.filter((file) => file.status === "rejected").map(componentKey));
  return files.filter((file) => file.action !== "reuse" && !excluded.has(componentKey(file)));
}

export function manifestComponents(files: ManifestFile[]): ManifestComponent[] {
  const unique = new Map(deployableFiles(files).map((file) => [componentKey(file), componentOf(file)]));
  return [...unique.values()].sort(
    (a, b) => a.type.localeCompare(b.type) || a.member.localeCompare(b.member),
  );
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildPackageXml(files: ManifestFile[], apiVersion: string): string {
  const types = new Map<string, string[]>();
  for (const { type, member } of manifestComponents(files)) {
    types.set(type, [...(types.get(type) ?? []), member]);
  }
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Package xmlns="http://soap.sforce.com/2006/04/metadata">`,
    ...[...types].flatMap(([name, members]) => [
      "    <types>",
      ...members.map((member) => `        <members>${escape(member)}</members>`),
      `        <name>${name}</name>`,
      "    </types>",
    ]),
    `    <version>${apiVersion}</version>`,
    `</Package>`,
    ``,
  ].join("\n");
}
