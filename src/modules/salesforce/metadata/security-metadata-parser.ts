import type { ToolingPermissionSetRecord } from "./salesforce-security.types.js";

/** Known PermissionSet boolean fields exposed via Tooling/REST (not exhaustive). */
/** Fields widely available on PermissionSet in REST API v59+ (org-specific fields omitted). */
export const TOOLING_SYSTEM_PERMISSION_FIELDS = [
  "PermissionsApiEnabled",
  "PermissionsModifyAllData",
  "PermissionsViewAllData",
  "PermissionsAuthorApex",
  "PermissionsCustomizeApplication",
  "PermissionsManageUsers",
  "PermissionsViewSetup",
] as const;

export type ParsedSystemPermission = {
  permissionApiName: string;
  enabled: boolean;
};

export function extractSystemPermissionsFromPermissionSet(
  record: ToolingPermissionSetRecord,
): ParsedSystemPermission[] {
  const output: ParsedSystemPermission[] = [];
  for (const field of TOOLING_SYSTEM_PERMISSION_FIELDS) {
    const value = record[field];
    if (typeof value === "boolean") {
      output.push({
        permissionApiName: field.replace(/^Permissions/, ""),
        enabled: value,
      });
    }
  }
  return output;
}

export type ParsedProfileMetadataXml = {
  description?: string;
  userLicense?: string;
  loginIpRanges: Array<{ startAddress?: string; endAddress?: string }>;
  loginHours?: string;
  tabVisibilities: Array<{ tab: string; visibility: string }>;
  applicationVisibilities: Array<{ application: string; visible: boolean; default: boolean }>;
  apexClassAccesses: Array<{ apexClass: string; enabled: boolean }>;
  pageAccesses: Array<{ apexPage: string; enabled: boolean }>;
};

export function parseProfileMetadataXml(xml: string): ParsedProfileMetadataXml {
  const descriptionMatch = xml.match(/<description>([^<]*)<\/description>/i);
  const userLicenseMatch = xml.match(/<userLicense>([^<]*)<\/userLicense>/i);
  const loginHoursMatch = xml.match(/<loginHours>([\s\S]*?)<\/loginHours>/i);

  const loginIpRanges: ParsedProfileMetadataXml["loginIpRanges"] = [];
  const rangeMatches = xml.matchAll(
    /<loginIpRanges>[\s\S]*?<startAddress>([^<]*)<\/startAddress>[\s\S]*?<endAddress>([^<]*)<\/endAddress>[\s\S]*?<\/loginIpRanges>/gi,
  );
  for (const match of rangeMatches) {
    loginIpRanges.push({
      startAddress: match[1] || undefined,
      endAddress: match[2] || undefined,
    });
  }

  const tabVisibilities: ParsedProfileMetadataXml["tabVisibilities"] = [];
  const tabMatches = xml.matchAll(
    /<tabVisibilities>[\s\S]*?<tab>([^<]*)<\/tab>[\s\S]*?<visibility>([^<]*)<\/visibility>[\s\S]*?<\/tabVisibilities>/gi,
  );
  for (const match of tabMatches) {
    tabVisibilities.push({
      tab: match[1]?.trim() ?? "",
      visibility: match[2]?.trim() ?? "DefaultOn",
    });
  }

  const applicationVisibilities: ParsedProfileMetadataXml["applicationVisibilities"] = [];
  const appMatches = xml.matchAll(
    /<applicationVisibilities>[\s\S]*?<application>([^<]*)<\/application>[\s\S]*?<visible>([^<]*)<\/visible>[\s\S]*?<default>([^<]*)<\/default>[\s\S]*?<\/applicationVisibilities>/gi,
  );
  for (const match of appMatches) {
    applicationVisibilities.push({
      application: match[1]?.trim() ?? "",
      visible: match[2]?.toLowerCase() === "true",
      default: match[3]?.toLowerCase() === "true",
    });
  }

  const apexClassAccesses: ParsedProfileMetadataXml["apexClassAccesses"] = [];
  const classMatches = xml.matchAll(
    /<classAccesses>[\s\S]*?<apexClass>([^<]*)<\/apexClass>[\s\S]*?<enabled>([^<]*)<\/enabled>[\s\S]*?<\/classAccesses>/gi,
  );
  for (const match of classMatches) {
    apexClassAccesses.push({
      apexClass: match[1]?.trim() ?? "",
      enabled: match[2]?.toLowerCase() === "true",
    });
  }

  const pageAccesses: ParsedProfileMetadataXml["pageAccesses"] = [];
  const pageMatches = xml.matchAll(
    /<pageAccesses>[\s\S]*?<apexPage>([^<]*)<\/apexPage>[\s\S]*?<enabled>([^<]*)<\/enabled>[\s\S]*?<\/pageAccesses>/gi,
  );
  for (const match of pageMatches) {
    pageAccesses.push({
      apexPage: match[1]?.trim() ?? "",
      enabled: match[2]?.toLowerCase() === "true",
    });
  }

  return {
    description: descriptionMatch?.[1] || undefined,
    userLicense: userLicenseMatch?.[1] || undefined,
    loginHours: loginHoursMatch?.[1]?.trim() || undefined,
    loginIpRanges,
    tabVisibilities,
    applicationVisibilities,
    apexClassAccesses,
    pageAccesses,
  };
}

export function mapSetupEntityTypeToComponentType(
  setupEntityType: string,
): "apex_class" | "visualforce_page" | "lightning_component" | "other" {
  const normalized = setupEntityType.toLowerCase();
  if (normalized.includes("lightningcomponent") || normalized.includes("auradefinition")) {
    return "lightning_component";
  }
  if (normalized.includes("apexclass") || normalized === "apexclass") {
    return "apex_class";
  }
  if (normalized.includes("apex")) {
    return "apex_class";
  }
  if (normalized.includes("visualforce") || normalized.includes("apexpage")) {
    return "visualforce_page";
  }
  return "other";
}