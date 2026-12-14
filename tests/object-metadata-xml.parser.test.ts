import { describe, expect, it } from "vitest";
import {
  objectApiNameFromMetadataFullName,
  parseLayoutXml,
  parseRecordTypeXml,
  parseValidationRuleXml,
} from "../src/modules/salesforce/metadata/object-metadata-xml.parser.js";

describe("object metadata xml parser", () => {
  it("parses validation rule full names and xml fields", () => {
    const fullName = "Account.Require_Phone";
    expect(objectApiNameFromMetadataFullName("ValidationRule", fullName)).toBe("Account");
    const parsed = parseValidationRuleXml(
      `<ValidationRule><active>true</active><errorMessage>Phone required</errorMessage></ValidationRule>`,
      fullName,
    );
    expect(parsed.apiName).toBe("Require_Phone");
    expect(parsed.active).toBe(true);
    expect(parsed.errorMessage).toBe("Phone required");
  });

  it("parses record types", () => {
    const parsed = parseRecordTypeXml(
      `<RecordType><label>Enterprise</label><active>true</active></RecordType>`,
      "Account.Enterprise",
    );
    expect(parsed.objectApiName).toBe("Account");
    expect(parsed.label).toBe("Enterprise");
  });

  it("parses layouts from dashed full names", () => {
    const parsed = parseLayoutXml(`<Layout><layoutType>Standard</layoutType></Layout>`, "Account-Account Layout");
    expect(parsed.objectApiName).toBe("Account");
    expect(parsed.apiName).toBe("Account Layout");
    expect(parsed.layoutType).toBe("Standard");
  });
});