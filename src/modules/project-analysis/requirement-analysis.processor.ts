import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { redactSecrets } from "../../config/ai-secrets.js";
import { AppError } from "../../middleware/error-handler.js";
import {
  createAnalysisAiClient,
  providerNotConfiguredCode,
  resolveAnalysisAiProvider,
} from "../organization-analysis/analysis-ai.js";
import type { ClaudeClient } from "../organization-analysis/claude.client.js";
import { buildOrganizationMetadataContext } from "../organization-analysis/metadata-context.builder.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { Project } from "../projects/project.model.js";
import { assertChunkBudget, splitTextForContext } from "./project-analysis.chunking.js";
import {
  buildRequirementAnalysisPrompt,
  mergeRequirementAnalyses,
  parseRequirementAnalysisResponse,
} from "./project-analysis.prompt.js";
import { ProjectDocumentExtraction } from "./models/project-document-extraction.model.js";
import { ProjectRequirementAnalysis } from "./models/project-requirement-analysis.model.js";
import type { RequirementAnalysisResult } from "./project-analysis.types.js";

export type RequirementAnalysisProcessorDeps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

function emptyAnalysis(): RequirementAnalysisResult {
  return {
    businessRequirements: [],
    functionalRequirements: [],
    nonFunctionalRequirements: [],
    businessRules: [],
    userRoles: [],
    salesforceObjects: [],
    integrations: [],
    technicalConstraints: [],
    missingInformation: [],
    clarificationQuestions: [],
    assumptions: [],
  };
}

export function createRequirementAnalysisProcessor(
  deps: RequirementAnalysisProcessorDeps,
) {
  async function failJob(jobId: string, errorCode: string, errorMessage: string) {
    await ProjectRequirementAnalysis.updateOne(
      { _id: jobId },
      {
        $set: {
          status: "failed",
          failedAt: new Date(),
          errorCode,
          errorMessage,
        },
      },
    );
  }

  async function run(jobId: string): Promise<void> {
    const job = await ProjectRequirementAnalysis.findOneAndUpdate(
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
      await failJob(
        job._id.toString(),
        providerNotConfiguredCode(deps.env.AI_PROVIDER),
        error instanceof Error ? error.message : "AI provider is not configured",
      );
      return;
    }

    try {
      const project = await Project.findOne({
        _id: job.projectId,
        workspaceId: job.workspaceId,
      });
      if (!project) {
        throw new AppError("Project not found", 404);
      }

      const extractions = await ProjectDocumentExtraction.find({
        projectId: project._id,
        workspaceId: project.workspaceId,
        status: "completed",
      }).sort({ originalName: 1 });

      const documentSections = extractions.map((item) => ({
        originalName: item.originalName,
        text: item.extractedText,
      }));

      let salesforceMetadataJson: string | undefined;
      if (job.salesforceConnectionId) {
        const connection = await SalesforceConnection.findOne({
          _id: job.salesforceConnectionId,
          workspaceId: job.workspaceId,
          connectionStatus: { $ne: "revoked" },
        });
        if (connection) {
          const { context, snapshotRefs } = await buildOrganizationMetadataContext({
            workspaceId: job.workspaceId,
            salesforceConnectionId: connection._id,
            maxChars: Math.min(
              deps.env.ORGANIZATION_ANALYSIS_MAX_CONTEXT_CHARS,
              Math.floor(deps.env.PROJECT_ANALYSIS_MAX_CONTEXT_CHARS / 3),
            ),
          });
          if (snapshotRefs.length > 0) {
            salesforceMetadataJson = JSON.stringify(context);
          }
        }
      }

      const combinedDocuments =
        documentSections.length === 0
          ? ""
          : documentSections
              .map((section) => `--- ${section.originalName} ---\n${section.text}`)
              .join("\n\n");

      const metadataBudget = salesforceMetadataJson
        ? Math.min(
            salesforceMetadataJson.length,
            Math.floor(deps.env.PROJECT_ANALYSIS_MAX_CONTEXT_CHARS / 3),
          )
        : 0;
      const documentBudget = Math.max(
        4_000,
        deps.env.PROJECT_ANALYSIS_MAX_CONTEXT_CHARS - metadataBudget - 8_000,
      );
      const chunks = splitTextForContext(combinedDocuments, documentBudget);
      const workChunks = chunks.length > 0 ? chunks : [""];
      assertChunkBudget(workChunks.length, deps.env.PROJECT_ANALYSIS_MAX_CHUNKS);

      const client = deps.createClaude
        ? deps.createClaude({ apiKey: selected.apiKey, model: selected.model })
        : createAnalysisAiClient(deps.env, selected);

      const partials: RequirementAnalysisResult[] = [];
      for (let index = 0; index < workChunks.length; index += 1) {
        const chunkText = workChunks[index] ?? "";
        const prompt = buildRequirementAnalysisPrompt({
          projectName: project.projectName,
          projectPrompt: project.projectPrompt,
          documentSections:
            chunkText.length === 0
              ? []
              : [{ originalName: `chunk-${index + 1}`, text: chunkText }],
          salesforceMetadataJson: salesforceMetadataJson?.slice(0, metadataBudget),
          previousPartialJson:
            index > 0 ? JSON.stringify(mergeRequirementAnalyses(partials)) : undefined,
          chunkIndex: index,
          chunkCount: workChunks.length,
        });
        const text = await client.completeJson(prompt);
        partials.push(parseRequirementAnalysisResponse(text));
      }

      const result =
        partials.length === 0 ? emptyAnalysis() : mergeRequirementAnalyses(partials);
      if (
        documentSections.length === 0 &&
        !salesforceMetadataJson &&
        result.missingInformation.every(
          (item) => !item.toLowerCase().includes("document"),
        )
      ) {
        result.missingInformation.push(
          "No extracted project documents were available; analysis is based on the project prompt only.",
        );
      }

      await ProjectRequirementAnalysis.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "completed",
            completedAt: new Date(),
            result,
            chunkCount: workChunks.length,
            modelId: selected.model,
            provider: selected.provider,
          },
        },
      );
    } catch (error) {
      const message = redactSecrets(
        error instanceof Error ? error.message : "Requirement analysis failed",
        [selected.apiKey],
      );
      deps.logger?.error({ jobId, error: message }, "Project requirement analysis failed");
      await failJob(
        jobId,
        error instanceof AppError ? String(error.statusCode) : "REQUIREMENT_ANALYSIS_FAILED",
        message,
      );
    }
  }

  return { run };
}
