import { sanitizeMetadata } from "./audit-sanitize.js";
import type { AuditRecordInput, SafeAuditRecord } from "./audit.types.js";

export function buildAuditRecord(input: AuditRecordInput): SafeAuditRecord {
  return {
    actorId: input.actorId,
    workspaceId: input.workspaceId,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    metadata: sanitizeMetadata(input.metadata ?? {}),
    timestamp: (input.timestamp ?? new Date()).toISOString(),
  };
}