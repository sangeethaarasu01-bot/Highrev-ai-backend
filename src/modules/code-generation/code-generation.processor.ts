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
import { SalesforceApexSourceCode } from "../salesforce/metadata/models/salesforce-apex-source-code.model.js";
import { SalesforceApexClassMetadata } from "../salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "../salesforce/metadata/models/salesforce-apex-trigger-metadata.model.js";
import { Project } from "../projects/project.model.js";
import { ProjectTechnicalDesign } from "../project-analysis/models/project-technical-design.model.js";
import { ProjectUserStory } from "../project-analysis/models/project-user-story.model.js";
import {
  buildSalesforceComponentInventory,
  emptySalesforceComponentInventory,
  serializeInventoryForPrompt,
} from "../project-analysis/salesforce-component-inventory.js";
import { ProjectCodeGenerationJob } from "./models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "./models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "./models/project-generated-artifact-version.model.js";
import {
  classifyComponentAction,
  componentsForCategory,
} from "./generation-eligibility.js";
import { generateApexArtifacts } from "./generators/apex.generator.js";
import { generateLwcArtifacts } from "./generators/lwc.generator.js";
import { generateFlowArtifacts } from "./generators/flow.generator.js";
import { generateMetadataArtifacts } from "./generators/metadata.generator.js";
import type { GeneratedFile } from "./code-generation.types.js";

export type CodeGenerationProcessorDeps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

export function createCodeGenerationProcessor(deps: CodeGenerationProcessorDeps) {
  async function failJob(jobId: string, errorCode: string, errorMessage: string) {
    await ProjectCodeGenerationJob.updateOne(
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

  async function persistFiles(input: {
    jobId: string;
    workspaceId: mongoose.Types.ObjectId;
    projectId: mongoose.Types.ObjectId;
    userStoryId: mongoose.Types.ObjectId;
    technicalDesignId: mongoose.Types.ObjectId;
    storyId: string;
    files: GeneratedFile[];
    sourceFingerprint: string;
    modelId: string;
    provider: string;
    forceRegenerate: boolean;
  }) {
    let count = 0;
    for (const file of input.files) {
      const existing = await ProjectGeneratedArtifact.findOne({
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        packagePath: file.packagePath,
      });
      if (
        existing &&
        !input.forceRegenerate &&
        existing.sourceFingerprint === input.sourceFingerprint
      ) {
        count += 1;
        continue;
      }
      if (existing) {
        await ProjectGeneratedArtifactVersion.create({
          workspaceId: existing.workspaceId,
          projectId: existing.projectId,
          artifactId: existing._id,
          technicalDesignId: existing.technicalDesignId,
          version: existing.version,
          status: existing.status,
          action: existing.action,
          packagePath: existing.packagePath,
          content: existing.content,
          originalContent: existing.originalContent,
          sourceFingerprint: existing.sourceFingerprint,
          modelId: existing.modelId,
          provider: existing.provider,
          jobId: existing.jobId,
          archivedAt: new Date(),
        });
        existing.jobId = new mongoose.Types.ObjectId(input.jobId);
        existing.technicalDesignId = input.technicalDesignId;
        existing.userStoryId = input.userStoryId;
        existing.storyId = input.storyId;
        existing.category = file.category;
        existing.kind = file.kind;
        existing.apiName = file.apiName;
        existing.parentObjectApiName = file.parentObjectApiName;
        existing.fileName = file.fileName;
        existing.language = file.language;
        existing.content = file.content;
        existing.originalContent =
          file.originalContent ??
          (file.action === "propose_change"
            ? existing.originalContent ?? existing.content
            : undefined);
        existing.action = file.action;
        existing.status = "draft";
        existing.version += 1;
        existing.dependencies = file.dependencies;
        existing.notes = file.notes;
        existing.sourceFingerprint = input.sourceFingerprint;
        existing.modelId = input.modelId;
        existing.provider = input.provider;
        existing.reviewNote = undefined;
        existing.reviewedAt = undefined;
        existing.reviewedBy = undefined;
        existing.editedAt = undefined;
        await existing.save();
      } else {
        await ProjectGeneratedArtifact.create({
          workspaceId: input.workspaceId,
          projectId: input.projectId,
          userStoryId: input.userStoryId,
          technicalDesignId: input.technicalDesignId,
          jobId: input.jobId,
          storyId: input.storyId,
          category: file.category,
          kind: file.kind,
          apiName: file.apiName,
          parentObjectApiName: file.parentObjectApiName,
          fileName: file.fileName,
          packagePath: file.packagePath,
          language: file.language,
          content: file.content,
          originalContent: file.originalContent,
          action: file.action,
          status: "draft",
          version: 1,
          dependencies: file.dependencies,
          notes: file.notes,
          sourceFingerprint: input.sourceFingerprint,
          modelId: input.modelId,
          provider: input.provider,
        });
      }
      count += 1;
    }
    return count;
  }

  async function run(jobId: string): Promise<void> {
    const job = await ProjectCodeGenerationJob.findOneAndUpdate(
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

      const designs = await ProjectTechnicalDesign.find({
        _id: { $in: job.technicalDesignIds },
        workspaceId: job.workspaceId,
        projectId: job.projectId,
        status: "approved",
      }).sort({ storyId: 1 });
      if (designs.length === 0) {
        throw new AppError("Only approved technical designs can enter code generation", 400);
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

      const client = deps.createClaude
        ? deps.createClaude({ apiKey: selected.apiKey, model: selected.model })
        : createAnalysisAiClient(deps.env, selected, {
            timeoutMs: Math.max(deps.env.ORGANIZATION_ANALYSIS_TIMEOUT_MS, 180_000),
            maxTokens: 12_000,
          });

      const inventoryJson = serializeInventoryForPrompt(inventory, 8_000);
      let artifactCount = 0;
      let failures = 0;
      let lastError: string | undefined;

      for (const design of designs) {
        const story = await ProjectUserStory.findOne({
          _id: design.userStoryId,
          workspaceId: job.workspaceId,
          projectId: job.projectId,
        });
        if (!story) {
          failures += 1;
          lastError = `User story for ${design.storyId} was not found`;
          continue;
        }

        const actions = new Map(
          design.result.components.map((component) => [
            component.apiName,
            classifyComponentAction(component, inventory),
          ]),
        );

        const existingApex = await SalesforceApexSourceCode.find({
          workspaceId: job.workspaceId,
        })
          .select("+body componentType salesforceId")
          .limit(20)
          .lean();
        const sourceIds = existingApex.map((item) => item.salesforceId);
        const [classMeta, triggerMeta] = await Promise.all([
          sourceIds.length
            ? SalesforceApexClassMetadata.find({
                workspaceId: job.workspaceId,
                salesforceId: { $in: sourceIds },
              })
                .select("name salesforceId")
                .lean()
            : [],
          sourceIds.length
            ? SalesforceApexTriggerMetadata.find({
                workspaceId: job.workspaceId,
                salesforceId: { $in: sourceIds },
              })
                .select("name salesforceId")
                .lean()
            : [],
        ]);
        const nameBySalesforceId = new Map(
          [...classMeta, ...triggerMeta].map((item) => [item.salesforceId, item.name]),
        );
        const originalByApiName = new Map(
          existingApex
            .filter((item) => nameBySalesforceId.get(item.salesforceId) && item.body)
            .map((item) => [nameBySalesforceId.get(item.salesforceId)!, item.body] as const),
        );

        const context = {
          projectName: project.projectName,
          projectPrompt: project.projectPrompt,
          storyJson: JSON.stringify({
            storyId: story.storyId,
            title: story.title,
            statement: story.statement,
            acceptanceCriteria: story.acceptanceCriteria,
          }),
          designJson: JSON.stringify({
            storyId: design.result.storyId,
            components: design.result.components,
            implementationApproach: design.result.implementationApproach,
            acceptanceCriteriaMappings: design.result.acceptanceCriteriaMappings,
            assumptions: design.result.assumptions,
          }),
          inventoryJson,
          existingSourceJson:
            existingApex.length > 0
              ? JSON.stringify(
                  existingApex.map((item) => ({
                    apiName: nameBySalesforceId.get(item.salesforceId),
                    componentType: item.componentType,
                    salesforceId: item.salesforceId,
                    bodyPreview: item.body?.slice(0, 4000),
                  })),
                )
              : undefined,
          apiVersion: deps.env.SALESFORCE_API_VERSION,
        };

        const files: GeneratedFile[] = [];
        try {
          const apexComponents = componentsForCategory(design.result, "apex");
          if (apexComponents.length > 0) {
            files.push(
              ...(await generateApexArtifacts({
                client,
                context,
                components: apexComponents,
                actions,
              })),
            );
          }
          const lwcComponents = componentsForCategory(design.result, "lwc");
          if (lwcComponents.length > 0) {
            files.push(
              ...(await generateLwcArtifacts({
                client,
                context,
                components: lwcComponents,
                actions,
              })),
            );
          }
          const flowComponents = componentsForCategory(design.result, "flow");
          if (flowComponents.length > 0) {
            files.push(
              ...(await generateFlowArtifacts({
                client,
                context,
                components: flowComponents,
                actions,
              })),
            );
          }
          const metadataComponents = componentsForCategory(design.result, "metadata");
          if (metadataComponents.length > 0) {
            files.push(
              ...(await generateMetadataArtifacts({
                client,
                context,
                components: metadataComponents,
                actions,
              })),
            );
          }

          for (const file of files) {
            if (file.action === "propose_change" && !file.originalContent) {
              file.originalContent = originalByApiName.get(file.apiName);
            }
          }

          artifactCount += await persistFiles({
            jobId: job._id.toString(),
            workspaceId: job.workspaceId,
            projectId: job.projectId,
            userStoryId: story._id,
            technicalDesignId: design._id,
            storyId: story.storyId,
            files,
            sourceFingerprint: job.sourceFingerprint,
            modelId: selected.model,
            provider: selected.provider,
            forceRegenerate: job.forceRegenerate,
          });
        } catch (error) {
          failures += 1;
          lastError = redactSecrets(
            error instanceof Error ? error.message : "Code generation failed",
            [selected.apiKey],
          );
          deps.logger?.error(
            { jobId, storyId: story.storyId, error: lastError },
            "Code generation failed for design",
          );
        }
      }

      if (artifactCount === 0) {
        throw new AppError(lastError ?? "Code generation failed", 502);
      }

      await ProjectCodeGenerationJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: failures > 0 ? "completed_with_errors" : "completed",
            completedAt: new Date(),
            artifactCount,
            modelId: selected.model,
            provider: selected.provider,
            errorMessage: failures > 0 ? lastError : undefined,
            errorCode: failures > 0 ? "CODE_GENERATION_PARTIAL_FAILURE" : undefined,
          },
        },
      );
    } catch (error) {
      const message = redactSecrets(
        error instanceof Error ? error.message : "Code generation failed",
        [selected.apiKey],
      );
      deps.logger?.error({ jobId, error: message }, "Code generation failed");
      await failJob(
        jobId,
        error instanceof AppError ? String(error.statusCode) : "CODE_GENERATION_FAILED",
        message,
      );
    }
  }

  return { run };
}
