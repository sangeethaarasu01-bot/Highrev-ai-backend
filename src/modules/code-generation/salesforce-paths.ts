import { AppError } from "../../middleware/error-handler.js";
import type { ArtifactKind } from "./code-generation.types.js";

const APEX_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const LWC_NAME = /^[a-z][A-Za-z0-9]{0,39}$/;
const METADATA_NAME = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const CUSTOM_SUFFIX = /__c$/;

export function assertApexApiName(apiName: string): string {
  if (!APEX_NAME.test(apiName)) {
    throw new AppError(`Invalid Apex API name: ${apiName}`, 502);
  }
  return apiName;
}

export function assertLwcApiName(apiName: string): string {
  if (!LWC_NAME.test(apiName)) {
    throw new AppError(`Invalid LWC bundle name: ${apiName}`, 502);
  }
  return apiName;
}

export function assertMetadataApiName(apiName: string): string {
  if (!METADATA_NAME.test(apiName)) {
    throw new AppError(`Invalid Salesforce API name: ${apiName}`, 502);
  }
  return apiName;
}

export function packagePathFor(input: {
  kind: ArtifactKind;
  apiName: string;
  parentObjectApiName?: string;
}): string {
  const { kind, apiName, parentObjectApiName } = input;
  switch (kind) {
    case "apex_class":
    case "apex_test":
      return `force-app/main/default/classes/${apiName}.cls`;
    case "apex_meta":
      return `force-app/main/default/classes/${apiName}.cls-meta.xml`;
    case "apex_trigger":
      return `force-app/main/default/triggers/${apiName}.trigger`;
    case "lwc_html":
      return `force-app/main/default/lwc/${apiName}/${apiName}.html`;
    case "lwc_js":
      return `force-app/main/default/lwc/${apiName}/${apiName}.js`;
    case "lwc_css":
      return `force-app/main/default/lwc/${apiName}/${apiName}.css`;
    case "lwc_xml":
      return `force-app/main/default/lwc/${apiName}/${apiName}.js-meta.xml`;
    case "flow_xml":
      return `force-app/main/default/flows/${apiName}.flow-meta.xml`;
    case "custom_object":
      return `force-app/main/default/objects/${apiName}/${apiName}.object-meta.xml`;
    case "custom_field":
      if (!parentObjectApiName) {
        throw new AppError(`Custom field ${apiName} is missing a parent object`, 502);
      }
      return `force-app/main/default/objects/${parentObjectApiName}/fields/${apiName}.field-meta.xml`;
    case "validation_rule":
      if (!parentObjectApiName) {
        throw new AppError(`Validation rule ${apiName} is missing a parent object`, 502);
      }
      return `force-app/main/default/objects/${parentObjectApiName}/validationRules/${apiName}.validationRule-meta.xml`;
    case "permission_set":
      return `force-app/main/default/permissionsets/${apiName}.permissionset-meta.xml`;
    default:
      throw new AppError(`Unsupported artifact kind: ${kind}`, 502);
  }
}

export function fileNameFor(kind: ArtifactKind, apiName: string): string {
  switch (kind) {
    case "apex_class":
    case "apex_test":
      return `${apiName}.cls`;
    case "apex_meta":
      return `${apiName}.cls-meta.xml`;
    case "apex_trigger":
      return `${apiName}.trigger`;
    case "lwc_html":
      return `${apiName}.html`;
    case "lwc_js":
      return `${apiName}.js`;
    case "lwc_css":
      return `${apiName}.css`;
    case "lwc_xml":
      return `${apiName}.js-meta.xml`;
    case "flow_xml":
      return `${apiName}.flow-meta.xml`;
    case "custom_object":
      return `${apiName}.object-meta.xml`;
    case "custom_field":
      return `${apiName}.field-meta.xml`;
    case "validation_rule":
      return `${apiName}.validationRule-meta.xml`;
    case "permission_set":
      return `${apiName}.permissionset-meta.xml`;
    default:
      return apiName;
  }
}

export function looksCustom(apiName: string): boolean {
  return CUSTOM_SUFFIX.test(apiName);
}

export function reuseStub(language: "apex" | "javascript" | "html" | "css" | "xml"): string {
  if (language === "xml" || language === "html") {
    return "<!-- highrev:reuse Existing Salesforce component was not overwritten. -->";
  }
  return "/* highrev:reuse Existing Salesforce component was not overwritten. */";
}

export function apexClassMetaXml(apiName: string, apiVersion: string): string {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<ApexClass xmlns="http://soap.sforce.com/2006/04/metadata">`,
    `    <apiVersion>${apiVersion}</apiVersion>`,
    `    <status>Active</status>`,
    `</ApexClass>`,
    ``,
  ].join("\n");
}

export function apexTriggerMetaXml(apiVersion: string): string {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<ApexTrigger xmlns="http://soap.sforce.com/2006/04/metadata">`,
    `    <apiVersion>${apiVersion}</apiVersion>`,
    `    <status>Active</status>`,
    `</ApexTrigger>`,
    ``,
  ].join("\n");
}

export function lwcMetaXml(apiName: string, apiVersion: string): string {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<LightningComponentBundle xmlns="http://soap.sforce.com/2006/04/metadata">`,
    `    <apiVersion>${apiVersion}</apiVersion>`,
    `    <isExposed>true</isExposed>`,
    `    <masterLabel>${apiName}</masterLabel>`,
    `</LightningComponentBundle>`,
    ``,
  ].join("\n");
}
