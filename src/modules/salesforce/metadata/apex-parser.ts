import type { ApexTriggerEvent } from "./models/salesforce-apex-trigger-metadata.model.js";
import type { ToolingApexTriggerRecord } from "./salesforce-tooling.types.js";

export function parseTriggerEvents(
  record: ToolingApexTriggerRecord,
): ApexTriggerEvent[] {
  const events: ApexTriggerEvent[] = [];

  if (record.UsageBeforeInsert) {
    events.push("before insert");
  }
  if (record.UsageAfterInsert) {
    events.push("after insert");
  }
  if (record.UsageBeforeUpdate) {
    events.push("before update");
  }
  if (record.UsageAfterUpdate) {
    events.push("after update");
  }
  if (record.UsageBeforeDelete) {
    events.push("before delete");
  }
  if (record.UsageAfterDelete) {
    events.push("after delete");
  }
  if (record.UsageAfterUndelete) {
    events.push("after undelete");
  }

  return events;
}