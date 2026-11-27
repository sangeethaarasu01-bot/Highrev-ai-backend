import { describe, expect, it } from "vitest";
import {
  extractSystemPermissionsFromPermissionSet,
  parseProfileMetadataXml,
} from "../src/modules/salesforce/metadata/security-metadata-parser.js";
import { mockPermissionSets } from "./salesforce-metadata-mock-security.js";

describe("security metadata parser", () => {
  it("extracts enabled system permissions from permission set records", () => {
    const profileShell = mockPermissionSets[0]!;
    const parsed = extractSystemPermissionsFromPermissionSet(profileShell);
    expect(parsed.some((item) => item.permissionApiName === "ApiEnabled")).toBe(
      true,
    );
    expect(parsed.find((item) => item.permissionApiName === "ModifyAllData")).toBe(
      undefined,
    );
  });

  it("parses profile login IP ranges from Metadata API XML", () => {
    const xml =
      '<?xml version="1.0"?><Profile><userLicense>Salesforce</userLicense><loginIpRanges><startAddress>10.0.0.0</startAddress><endAddress>10.0.0.255</endAddress></loginIpRanges></Profile>';
    const parsed = parseProfileMetadataXml(xml);
    expect(parsed.userLicense).toBe("Salesforce");
    expect(parsed.loginIpRanges[0]?.startAddress).toBe("10.0.0.0");
  });
});