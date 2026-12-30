import mongoose from "mongoose";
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
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { Project } from "../projects/project.model.js";
import { ProjectRequirementAnalysis } from "./models/project-requirement-analysis.model.js";
import { ProjectUserStory } from "./models/project-user-story.model.js";
import { ProjectTechnicalDesign } from "./models/project-technical-design.model.js";
import { ProjectTechnicalDesignJob } from "./models/project-technical-design-job.model.js";
import { ProjectTechnicalDesignVersion } from "./models/project-technical-design-version.model.js";
import {
  buildSalesforceComponentInventory,
  emptySalesforceComponentInventory,
  serializeInventoryForPrompt,
} from "./salesforce-component-inventory.js";
import { finalizeTechnicalDesignResult } from "./technical-design.reconcile.js";
import {
  buildTechnicalDesignPrompt,
  parseTechnicalDesignResponse,
} from "./technical-design.prompt.js";
import type { ProjectUserStoryDocument } from "./models/project-user-story.model.js";

export type TechnicalDesignProcessorDeps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

export function createTechnicalDesignProcessor(deps: TechnicalDesignProcessorDeps) {
  async function failJob(jobId: string, errorCode: string, errorMessage: string) {
    await ProjectTechnicalDesignJob.updateOne(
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

  async function persistDesign(input: {
    jobId: string;
    workspaceId: ProjectUserStoryDocument["workspaceId"];
    projectId: ProjectUserStoryDocument["projectId"];
    story: ProjectUserStoryDocument;
    result: ReturnType<typeof finalizeTechnicalDesignResult>;
    sourceFingerprint: string;
    modelId: string;
    provider: string;
    forceRegenerate: boolean;
  }) {
    const existing = await ProjectTechnicalDesign.findOne({
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      userStoryId: input.story._id,
    });

    if (
      existing &&
      !input.forceRegenerate &&
      existing.sourceFingerprint === input.sourceFingerprint
    ) {
      return existing;
    }

    if (existing) {
      await ProjectTechnicalDesignVersion.create({
        workspaceId: existing.workspaceId,
        projectId: existing.projectId,
        designId: existing._id,
        userStoryId: existing.userStoryId,
        storyId: existing.storyId,
        version: existing.version,
        status: existing.status,
        sourceFingerprint: existing.sourceFingerprint,
        modelId: existing.modelId,
        provider: existing.provider,
        jobId: existing.jobId,
        result: existing.result,
        archivedAt: new Date(),
      });
      existing.jobId = new mongoose.Types.ObjectId(input.jobId);
      existing.version += 1;
      existing.status = "draft";
      existing.sourceFingerprint = input.sourceFingerprint;
      existing.modelId = input.modelId;
      existing.provider = input.provider;
      existing.result = input.result;
      existing.reviewNote = undefined;
      existing.reviewedAt = undefined;
      existing.reviewedBy = undefined;
      existing.editedAt = undefined;
      await existing.save();
      return existing;
    }

    return ProjectTechnicalDesign.create({
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      userStoryId: input.story._id,
      storyId: input.story.storyId,
      jobId: input.jobId,
      version: 1,
      status: "draft",
      sourceFingerprint: input.sourceFingerprint,
      modelId: input.modelId,
      provider: input.provider,
      result: input.result,
    });
  }

  async function run(jobId: string): Promise<void> {
    const job = await ProjectTechnicalDesignJob.findOneAndUpdate(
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

      const stories = await ProjectUserStory.find({
        _id: { $in: job.userStoryIds },
        workspaceId: job.workspaceId,
        projectId: job.projectId,
        status: "approved",
      }).sort({ storyId: 1 });
      if (stories.length === 0) {
        throw new AppError("Only approved user stories can enter technical design generation", 400);
      }

      const analysis = await ProjectRequirementAnalysis.findOne({
        workspaceId: job.workspaceId,
        projectId: job.projectId,
        status: "completed",
      }).sort({ createdAt: -1 });
      if (!analysis) {
        throw new AppError("Completed requirement analysis is required before technical design", 400);
      }

      let inventory = emptySalesforceComponentInventory();
      if (job.salesforceConnectionId) {
        const connection = await SalesforceConnection.findOne({
          _id: job.salesforceConnectionId,
          workspaceId: job.workspaceId,
          connectionStatus: { $ne: "revoked" },
        });
        if (connection) {
          inventory = await buildSalesforceComponentInventory({
            workspaceId: job.workspaceId,
            salesforceConnectionId: connection._id,
          });
        }
      }

      const inventoryJson = serializeInventoryForPrompt(
        inventory,
        Math.min(12_000, Math.floor(deps.env.PROJECT_ANALYSIS_MAX_CONTEXT_CHARS / 4)),
      );

      const client = deps.createClaude
        ? deps.createClaude({ apiKey: selected.apiKey, model: selected.model })
        : createAnalysisAiClient(deps.env, selected, {
            timeoutMs: Math.max(deps.env.ORGANIZATION_ANALYSIS_TIMEOUT_MS, 180_000),
            maxTokens: 20_000,
          });

      const analysisJson = JSON.stringify(analysis.result);
      let designCount = 0;
      let storyFailures = 0;
      let lastError: string | undefined;

      for (const story of stories) {
        const existing = await ProjectTechnicalDesign.findOne({
          workspaceId: job.workspaceId,
          projectId: job.projectId,
          userStoryId: story._id,
        });
        if (
          !job.forceRegenerate &&
          existing &&
          existing.sourceFingerprint === job.sourceFingerprint
        ) {
          designCount += 1;
          continue;
        }

        try {
          const prompt = buildTechnicalDesignPrompt({
            projectName: project.projectName,
            projectPrompt: project.projectPrompt,
            storyJson: JSON.stringify({
              storyId: story.storyId,
              title: story.title,
              description: story.description,
              userRole: story.userRole,
              statement: story.statement,
              acceptanceCriteria: story.acceptanceCriteria,
              priority: story.priority,
              relatedRequirements: story.relatedRequirements,
              dependencies: story.dependencies,
              salesforceComponents: story.salesforceComponents,
              assumptions: story.assumptions,
            }),
            analysisJson,
            inventoryJson,
          });
          const text = await client.completeJson({ ...prompt, maxTokens: 20_000 });
          const parsed = parseTechnicalDesignResponse(text);
          const result = finalizeTechnicalDesignResult(parsed, inventory, {
            storyId: story.storyId,
            title: story.title,
            description: story.description,
            acceptanceCriteria: story.acceptanceCriteria,
          });
          await persistDesign({
            jobId: job._id.toString(),
            workspaceId: job.workspaceId,
            projectId: job.projectId,
            story,
            result,
            sourceFingerprint: job.sourceFingerprint,
            modelId: selected.model,
            provider: selected.provider,
            forceRegenerate: job.forceRegenerate,
          });
          designCount += 1;
        } catch (error) {
          storyFailures += 1;
          lastError = redactSecrets(
            error instanceof Error ? error.message : "Technical design generation failed",
            [selected.apiKey],
          );
          deps.logger?.error(
            { jobId, storyId: story.storyId, error: lastError },
            "Technical design generation failed for story",
          );
        }
      }

      if (designCount === 0) {
        throw new AppError(lastError ?? "Technical design generation failed", 502);
      }

      await ProjectTechnicalDesignJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: storyFailures > 0 ? "completed_with_errors" : "completed",
            completedAt: new Date(),
            designCount,
            modelId: selected.model,
            provider: selected.provider,
            errorMessage: storyFailures > 0 ? lastError : undefined,
            errorCode: storyFailures > 0 ? "TECHNICAL_DESIGN_PARTIAL_FAILURE" : undefined,
          },
        },
      );
    } catch (error) {
      const message = redactSecrets(
        error instanceof Error ? error.message : "Technical design generation failed",
        [selected.apiKey],
      );
      deps.logger?.error({ jobId, error: message }, "Technical design generation failed");
      await failJob(
        jobId,
        error instanceof AppError ? String(error.statusCode) : "TECHNICAL_DESIGN_FAILED",
        message,
      );
    }
  }

  return { run };
}
