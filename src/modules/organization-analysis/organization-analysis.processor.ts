import type { Logger } from "pino";
import { redactSecrets } from "../../config/ai-secrets.js";
import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import {
  createAnalysisAiClient,
  providerNotConfiguredCode,
  resolveAnalysisAiProvider,
} from "./analysis-ai.js";
import type { ClaudeClient } from "./claude.client.js";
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

function errorCodeFor(error: unknown): string {
  if (!(error instanceof AppError)) {
    return "ORGANIZATION_ANALYSIS_FAILED";
  }
  if (error.statusCode === 401) {
    return "AI_PROVIDER_AUTH";
  }
  if (error.statusCode === 429) {
    return "AI_PROVIDER_RATE_LIMIT";
  }
  if (error.statusCode === 504) {
    return "AI_PROVIDER_TIMEOUT";
  }
  return String(error.statusCode);
}

export function createOrganizationAnalysisProcessor(
  deps: OrganizationAnalysisProcessorDeps,
) {
  async function failJob(
    jobId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<void> {
    await OrganizationAnalysisJob.updateOne(
      { _id: jobId },
      {
        $set: {
          status: "failed",
          failedAt: new Date(),
          errorMessage,
          errorCode,
        },
      },
    );
  }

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

    let selected;
    try {
      selected = resolveAnalysisAiProvider(deps.env);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "AI provider is not configured";
      await failJob(
        job._id.toString(),
        providerNotConfiguredCode(deps.env.AI_PROVIDER),
        message,
      );
      return;
    }

    const secrets = [selected.apiKey];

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

      const client = deps.createClaude
        ? deps.createClaude({
            apiKey: selected.apiKey,
            model: selected.model,
          })
        : createAnalysisAiClient(deps.env, selected);

      const analysis = await client.analyzeOrganizationMetadata({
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
            modelId: selected.model,
          },
        },
      );
    } catch (error) {
      const message = redactSecrets(
        error instanceof Error ? error.message : "Organization analysis failed",
        secrets,
      );
      deps.logger?.error({ jobId, error: message }, "Organization analysis failed");

      await failJob(jobId, errorCodeFor(error), message);
    }
  }

  return { run };
}
