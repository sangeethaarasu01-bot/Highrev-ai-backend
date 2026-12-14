import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { createClaudeClient, type ClaudeClient } from "./claude.client.js";
import { buildOrganizationMetadataContext } from "./metadata-context.builder.js";
import { OrganizationAnalysisFinding } from "./models/organization-analysis-finding.model.js";
import { OrganizationAnalysisJob } from "./models/organization-analysis-job.model.js";
import type { AnalysisSeverity } from "./organization-analysis.types.js";

export type OrganizationAnalysisProcessorDeps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

const SEVERITY_RANK: Record<AnalysisSeverity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
  Informational: 4,
};

function countSeverities(
  findings: Array<{ severity: AnalysisSeverity }>,
): Record<AnalysisSeverity, number> {
  const counts: Record<AnalysisSeverity, number> = {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
    Informational: 0,
  };
  for (const finding of findings) {
    counts[finding.severity] += 1;
  }
  return counts;
}

export function createOrganizationAnalysisProcessor(
  deps: OrganizationAnalysisProcessorDeps,
) {
  const resolveClaude =
    deps.createClaude ??
    ((input) =>
      createClaudeClient({
        apiKey: input.apiKey,
        model: input.model,
      }));

  async function run(jobId: string): Promise<void> {
    const job = await OrganizationAnalysisJob.findOneAndUpdate(
      { _id: jobId, status: { $in: ["pending", "failed"] } },
      {
        $set: {
          status: "processing",
          startedAt: new Date(),
          errorMessage: undefined,
          errorCode: undefined,
          failedAt: undefined,
        },
      },
      { new: true },
    );

    if (!job) {
      return;
    }

    if (!deps.env.ANTHROPIC_API_KEY?.trim()) {
      await OrganizationAnalysisJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "failed",
            failedAt: new Date(),
            errorMessage: "Anthropic API key is not configured",
            errorCode: "ANTHROPIC_NOT_CONFIGURED",
          },
        },
      );
      return;
    }

    try {
      const connection = await SalesforceConnection.findOne({
        _id: job.salesforceConnectionId,
        workspaceId: job.workspaceId,
        connectionStatus: { $ne: "revoked" },
      });

      if (!connection) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }

      const { context, snapshotRefs } = await buildOrganizationMetadataContext({
        workspaceId: job.workspaceId,
        salesforceConnectionId: job.salesforceConnectionId,
        maxChars: deps.env.ORGANIZATION_ANALYSIS_MAX_CONTEXT_CHARS,
      });

      if (snapshotRefs.length === 0) {
        throw new AppError(
          "No completed metadata snapshots are available for analysis. Run metadata extraction first.",
          400,
        );
      }

      const claude = resolveClaude({
        apiKey: deps.env.ANTHROPIC_API_KEY,
        model: deps.env.ANTHROPIC_MODEL,
      });

      const analysis = await claude.analyzeOrganizationMetadata({
        orgLabel:
          connection.organizationName ??
          connection.username ??
          connection.salesforceOrgId,
        metadataContextJson: JSON.stringify(context),
      });

      await OrganizationAnalysisFinding.deleteMany({ analysisJobId: job._id });

      if (analysis.findings.length > 0) {
        await OrganizationAnalysisFinding.insertMany(
          analysis.findings.map((finding) => ({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            analysisJobId: job._id,
            ...finding,
            findingStatus: "open",
            severityRank: SEVERITY_RANK[finding.severity],
          })),
        );
      }

      const severityCounts = countSeverities(analysis.findings);

      await OrganizationAnalysisJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "completed",
            completedAt: new Date(),
            analysisStatus: analysis.analysisStatus,
            executiveSummary: analysis.executiveSummary,
            riskSummary: analysis.riskSummary,
            completenessNotes: analysis.completenessNotes,
            metadataSnapshotRefs: snapshotRefs,
            findingCount: analysis.findings.length,
            severityCounts,
            modelId: deps.env.ANTHROPIC_MODEL,
          },
        },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Organization analysis failed";
      deps.logger?.error({ jobId, error: message }, "Organization analysis failed");

      await OrganizationAnalysisJob.updateOne(
        { _id: jobId },
        {
          $set: {
            status: "failed",
            failedAt: new Date(),
            errorMessage: message,
            errorCode:
              error instanceof AppError
                ? String(error.statusCode)
                : "ORGANIZATION_ANALYSIS_FAILED",
          },
        },
      );
    }
  }

  return { run };
}