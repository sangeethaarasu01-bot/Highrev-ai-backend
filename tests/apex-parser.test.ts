import { describe, expect, it } from "vitest";
import { parseTriggerEvents } from "../src/modules/salesforce/metadata/apex-parser.js";
import type { ToolingApexTriggerRecord } from "../src/modules/salesforce/metadata/salesforce-tooling.types.js";

describe("parseTriggerEvents", () => {
  it("maps Salesforce Usage flags to trigger event labels", () => {
    const record: ToolingApexTriggerRecord = {
      Id: "01qTEST",
      Name: "TestTrigger",
      TableEnumOrId: "Account",
      ApiVersion: 59,
      Status: "Active",
      UsageBeforeInsert: true,
      UsageAfterInsert: true,
      UsageBeforeUpdate: true,
      UsageAfterUpdate: true,
      UsageBeforeDelete: true,
      UsageAfterDelete: true,
      UsageAfterUndelete: true,
    };

    expect(parseTriggerEvents(record)).toEqual([
      "before insert",
      "after insert",
      "before update",
      "after update",
      "before delete",
      "after delete",
      "after undelete",
    ]);
  });

  it("returns an empty array when no usage flags are set", () => {
    const record: ToolingApexTriggerRecord = {
      Id: "01qEMPTY",
      Name: "EmptyTrigger",
      TableEnumOrId: "Account",
      ApiVersion: 59,
      Status: "Active",
    };

    expect(parseTriggerEvents(record)).toEqual([]);
  });
});