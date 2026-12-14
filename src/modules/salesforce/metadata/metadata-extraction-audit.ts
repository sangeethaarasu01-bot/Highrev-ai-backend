import type { Logger } from "pino";
import { buildAuditRecord } from "../../../database/audit/build-audit-record.js";

export type MetadataAuditAction =
  | "metadata.extraction.started"
  | "metadata.extraction.completed"
  | "metadata.extraction.failed"
  | "metadata.extraction.partial";

export function logMetadataExtractionAudit(
  logger: Logger | undefined,
  input: {
    action: MetadataAuditAction;
    actorId: string;
    workspaceId: string;
    salesforceConnectionId: string;
    salesforceOrgId?: string;
    jobId: string;
    jobType: string;
    snapshotId?: string;
    result?: string;
    errorCategory?: string;
    failedComponentCount?: number;
    componentCategory?: string;
  },
): void {
  const record = buildAuditRecord({
    actorId: input.actorId,
    workspaceId: input.workspaceId,
    action: input.action,
    resourceType: "metadata_extraction_job",
    resourceId: input.jobId,
    metadata: {
      jobType: input.jobType,
      salesforceConnectionId: input.salesforceConnectionId,
      salesforceOrgId: input.salesforceOrgId,
      snapshotId: input.snapshotId,
      result: input.result,
      errorCategory: input.errorCategory,
      failedComponentCount: input.failedComponentCount,
      componentCategory: input.componentCategory ?? input.jobType,
    },
  });
  logger?.info({ audit: record }, "Metadata extraction audit event");
}