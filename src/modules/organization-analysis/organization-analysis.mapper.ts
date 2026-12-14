import type { OrganizationAnalysisFindingDocument } from "./models/organization-analysis-finding.model.js";
import type { OrganizationAnalysisJobDocument } from "./models/organization-analysis-job.model.js";

export function toPublicAnalysisJob(job: OrganizationAnalysisJobDocument) {
  return {
    id: job._id.toString(),
    workspaceId: job.workspaceId.toString(),
    salesforceConnectionId: job.salesforceConnectionId.toString(),
    status: job.status,
    analysisStatus: job.analysisStatus,
    executiveSummary: job.executiveSummary,
    riskSummary: job.riskSummary,
    completenessNotes: job.completenessNotes,
    findingCount: job.findingCount,
    severityCounts: job.severityCounts,
    metadataSnapshotRefs: job.metadataSnapshotRefs.map((item) => ({
      snapshotKind: item.snapshotKind,
      snapshotId: item.snapshotId.toString(),
      version: item.version,
      status: item.status,
    })),
    modelId: job.modelId,
    errorMessage: job.errorMessage,
    errorCode: job.errorCode,
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    failedAt: job.failedAt?.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toPublicAnalysisFinding(finding: OrganizationAnalysisFindingDocument) {
  return {
    id: finding._id.toString(),
    analysisJobId: finding.analysisJobId.toString(),
    title: finding.title,
    description: finding.description,
    category: finding.category,
    severity: finding.severity,
    affectedComponent: finding.affectedComponent,
    componentApiName: finding.componentApiName,
    evidence: finding.evidence,
    technicalExplanation: finding.technicalExplanation,
    recommendation: finding.recommendation,
    impact: finding.impact,
    suggestedRemediation: finding.suggestedRemediation,
    findingStatus: finding.findingStatus,
    createdAt: finding.createdAt.toISOString(),
    updatedAt: finding.updatedAt.toISOString(),
  };
}