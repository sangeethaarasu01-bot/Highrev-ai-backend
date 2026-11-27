import type { ToolingPermissionSetRecord } from "./salesforce-security.types.js";

/** Known PermissionSet boolean fields exposed via Tooling/REST (not exhaustive). */
export const TOOLING_SYSTEM_PERMISSION_FIELDS = [
  "PermissionsApiEnabled",
  "PermissionsModifyAllData",
  "PermissionsViewAllData",
  "PermissionsAuthorApex",
  "PermissionsCustomizeApplication",
  "PermissionsManageUsers",
  "PermissionsViewSetup",
  "PermissionsManageProfilesAndPermissionSets",
  "PermissionsManagePublicListViews",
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

  return {
    description: descriptionMatch?.[1] || undefined,
    userLicense: userLicenseMatch?.[1] || undefined,
    loginHours: loginHoursMatch?.[1]?.trim() || undefined,
    loginIpRanges,
  };
}

export function mapSetupEntityTypeToComponentType(
  setupEntityType: string,
): "apex_class" | "visualforce_page" | "other" {
  const normalized = setupEntityType.toLowerCase();
  if (normalized.includes("apex")) {
    return "apex_class";
  }
  if (normalized.includes("visualforce") || normalized.includes("page")) {
    return "visualforce_page";
  }
  return "other";
}