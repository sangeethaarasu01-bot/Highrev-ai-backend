import type { GeneratedFile } from "./code-generation.types.js";

function membersFor(files: GeneratedFile[], kinds: GeneratedFile["kind"][]): string[] {
  return [
    ...new Set(
      files
        .filter((file) => kinds.includes(file.kind) && file.action !== "reuse")
        .map((file) => file.apiName),
    ),
  ];
}

function typeBlock(name: string, members: string[]): string {
  if (members.length === 0) {
    return "";
  }
  return [
    "    <types>",
    ...members.map((member) => `        <members>${member}</members>`),
    `        <name>${name}</name>`,
    "    </types>",
  ].join("\n");
}

export function buildPackageXml(files: GeneratedFile[], apiVersion: string): string {
  const types = [
    typeBlock("ApexClass", membersFor(files, ["apex_class", "apex_test"])),
    typeBlock("ApexTrigger", membersFor(files, ["apex_trigger"])),
    typeBlock("LightningComponentBundle", membersFor(files, ["lwc_js", "lwc_html", "lwc_xml"])),
    typeBlock("Flow", membersFor(files, ["flow_xml"])),
    typeBlock("CustomObject", [
      ...new Set([
        ...membersFor(files, ["custom_object"]),
        ...files
          .filter(
            (file) =>
              (file.kind === "custom_field" || file.kind === "validation_rule") &&
              file.action !== "reuse" &&
              file.parentObjectApiName,
          )
          .map((file) => file.parentObjectApiName!),
      ]),
    ]),
    typeBlock("PermissionSet", membersFor(files, ["permission_set"])),
  ].filter(Boolean);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Package xmlns="http://soap.sforce.com/2006/04/metadata">`,
    ...types,
    `    <version>${apiVersion}</version>`,
    `</Package>`,
    ``,
  ].join("\n");
}
