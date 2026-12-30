/**
 * Verifies organization analysis against live MongoDB (selected AI provider optional).
 * Usage: npx tsx scripts/live-organization-analysis-verify.ts
 */
import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { buildOrganizationMetadataContext } from "../src/modules/organization-analysis/metadata-context.builder.js";
import { OrganizationAnalysisJob } from "../src/modules/organization-analysis/models/organization-analysis-job.model.js";
import { OrganizationAnalysisFinding } from "../src/modules/organization-analysis/models/organization-analysis-finding.model.js";
import { createOrganizationAnalysisProcessor } from "../src/modules/organization-analysis/organization-analysis.processor.js";
import type { ClaudeClient } from "../src/modules/organization-analysis/claude.client.js";
import {
  providerNotConfiguredCode,
  resolveAnalysisAiProvider,
} from "../src/modules/organization-analysis/analysis-ai.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);

  const connection = await SalesforceConnection.findOne({ connectionStatus: "active" }).lean();
  if (!connection) {
    console.log(JSON.stringify({ error: "no_active_connection" }));
    await disconnectDatabase(logger);
    return;
  }

  const contextReport = await buildOrganizationMetadataContext({
    workspaceId: connection.workspaceId,
    salesforceConnectionId: connection._id,
    maxChars: env.ORGANIZATION_ANALYSIS_MAX_CONTEXT_CHARS,
  });

  let selectedProvider: string | undefined;
  let selectedModel: string | undefined;
  try {
    const selected = resolveAnalysisAiProvider(env);
    selectedProvider = selected.provider;
    selectedModel = selected.model;
  } catch {
    selectedProvider = env.AI_PROVIDER;
  }

  const report: Record<string, unknown> = {
    snapshotRefs: contextReport.snapshotRefs.map((item) => ({
      kind: item.snapshotKind,
      version: item.version,
      status: item.status,
    })),
    coverageGaps: contextReport.context.coverageGaps,
    counts: contextReport.context.counts,
    contextCharLength: JSON.stringify(contextReport.context).length,
    aiProvider: selectedProvider,
    modelConfigured: Boolean(selectedModel),
  };

  const missingKeyEnv =
    env.AI_PROVIDER === "openrouter"
      ? { ...env, OPENROUTER_API_KEY: undefined }
      : { ...env, ANTHROPIC_API_KEY: undefined };
  const processorNoKey = createOrganizationAnalysisProcessor({
    env: missingKeyEnv,
    logger,
  });
  const missingKeyJob = await OrganizationAnalysisJob.create({
    workspaceId: connection.workspaceId,
    salesforceConnectionId: connection._id,
    createdBy: connection.connectedBy,
    status: "pending",
  });
  await processorNoKey.run(missingKeyJob._id.toString());
  const missingKeyAfter = await OrganizationAnalysisJob.findById(missingKeyJob._id).lean();
  report.missingApiKeyJob = {
    status: missingKeyAfter?.status,
    errorCode: missingKeyAfter?.errorCode,
    expectedErrorCode: providerNotConfiguredCode(env.AI_PROVIDER),
  };

  const invalidMock: ClaudeClient = {
    async completeJson() {
      throw new Error("completeJson should not be called");
    },
    async analyzeOrganizationMetadata() {
      return {
        analysisStatus: "complete",
        executiveSummary: "x",
        riskSummary: "x",
        findings: [
          {
            title: "bad",
            description: "bad",
            category: "Not A Real Category" as never,
            severity: "High",
            affectedComponent: "x",
            componentApiName: "x",
            evidence: "x",
            technicalExplanation: "x",
            recommendation: "x",
            impact: "x",
            suggestedRemediation: "x",
          },
        ],
      };
    },
  };

  const processorInvalid = createOrganizationAnalysisProcessor({
    env,
    logger,
    createClaude: () => invalidMock,
  });
  const invalidJob = await OrganizationAnalysisJob.create({
    workspaceId: connection.workspaceId,
    salesforceConnectionId: connection._id,
    createdBy: connection.connectedBy,
    status: "pending",
  });
  await processorInvalid.run(invalidJob._id.toString());
  const invalidAfter = await OrganizationAnalysisJob.findById(invalidJob._id).lean();
  report.invalidAiResponseJob = {
    status: invalidAfter?.status,
    errorMessage: invalidAfter?.errorMessage?.slice(0, 120),
  };

  if (contextReport.snapshotRefs.length === 0) {
    report.liveProviderJob = {
      skipped: "No completed metadata snapshots are available",
    };
  } else if (!selectedModel) {
    report.liveProviderJob = {
      skipped: "Selected AI provider is not configured",
    };
  } else {
    const liveProcessor = createOrganizationAnalysisProcessor({
      env: {
        ...env,
        ORGANIZATION_ANALYSIS_TIMEOUT_MS: Math.max(
          env.ORGANIZATION_ANALYSIS_TIMEOUT_MS,
          180_000,
        ),
      },
      logger,
    });
    const liveJob = await OrganizationAnalysisJob.create({
      workspaceId: connection.workspaceId,
      salesforceConnectionId: connection._id,
      createdBy: connection.connectedBy,
      status: "pending",
    });
    await liveProcessor.run(liveJob._id.toString());
    const liveAfter = await OrganizationAnalysisJob.findById(liveJob._id).lean();
    const findingSample = liveAfter
      ? await OrganizationAnalysisFinding.findOne({ analysisJobId: liveAfter._id })
          .select("title severity category componentApiName evidence")
          .lean()
      : null;
    report.liveProviderJob = {
      provider: selectedProvider,
      status: liveAfter?.status,
      analysisStatus: liveAfter?.analysisStatus,
      findingCount: liveAfter?.findingCount,
      severityCounts: liveAfter?.severityCounts,
      modelId: liveAfter?.modelId,
      errorCode: liveAfter?.errorCode,
      errorMessage: liveAfter?.errorMessage?.slice(0, 200),
      sampleFinding: findingSample
        ? {
            title: findingSample.title,
            severity: findingSample.severity,
            category: findingSample.category,
            componentApiName: findingSample.componentApiName,
          }
        : null,
    };
  }

  console.log(JSON.stringify(report, null, 2));
  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : "failed" }));
  process.exit(1);
});
