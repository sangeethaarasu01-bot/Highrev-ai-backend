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
} from "../project-analysis/salesforce-component-inventory.js";
import type {
  SalesforceComponentInventory,
  TechnicalDesignResult,
} from "../project-analysis/technical-design.types.js";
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
import { formatSource } from "./format-source.js";
import { HEARTBEAT_MS } from "./stale-jobs.js";
import type { ArtifactCategory, GeneratedFile } from "./code-generation.types.js";

const GENERATORS: Array<{ category: ArtifactCategory; label: string; generate: typeof generateApexArtifacts }> = [
  { category: "apex", label: "Apex", generate: generateApexArtifacts },
  { category: "lwc", label: "Lightning web components", generate: generateLwcArtifacts },
  { category: "flow", label: "Flows", generate: generateFlowArtifacts },
  { category: "metadata", label: "Metadata", generate: generateMetadataArtifacts },
];

const ATTEMPTS = 2;
const MAX_DESIGN_CHARS = 16_000;

/** Only the org metadata that the design mentions, so prompts stay small and relevant. */
function relevantInventory(inventory: SalesforceComponentInventory, design: TechnicalDesignResult) {
  const text = JSON.stringify([design.components, design.implementationApproach]).toLowerCase();
  const mentioned = new Set(text.match(/[a-z][a-z0-9_]*/g) ?? []);
  const has = (name: string | undefined) => Boolean(name && mentioned.has(name.toLowerCase()));
  const objects = inventory.objects.filter((item) => has(item.apiName)).slice(0, 8);
  const fields: Record<string, string[]> = {};
  for (const object of objects) {
    fields[object.apiName] = inventory.fields
      .filter((field) => field.objectApiName === object.apiName)
      .sort((a, b) => Number(has(b.apiName) || b.required) - Number(has(a.apiName) || a.required))
      .slice(0, 30)
      .map((field) => `${field.apiName} (${field.dataType}${field.required ? ", required" : ""})`);
  }
  return JSON.stringify({
    fields,
    apexClasses: inventory.apexClasses.filter((item) => has(item.name)).map((item) => item.name),
    apexTriggers: inventory.apexTriggers.filter((item) => has(item.name) || has(item.relatedObject)).slice(0, 10),
    flows: inventory.flows.filter((item) => has(item.apiName) || has(item.triggerObject)).slice(0, 10),
    lwcBundles: inventory.lwcBundles.filter((item) => has(item.developerName)).map((item) => item.developerName),
  });
}

function designForPrompt(design: TechnicalDesignResult) {
  const full = JSON.stringify({
    storyId: design.storyId,
    components: design.components,
    implementationApproach: design.implementationApproach,
    acceptanceCriteriaMappings: design.acceptanceCriteriaMappings,
    assumptions: design.assumptions,
  });
  if (full.length <= MAX_DESIGN_CHARS) return full;
  const clip = (value: string | undefined, max: number) => (value ?? "").slice(0, max);
  const approach = design.implementationApproach;
  return JSON.stringify({
    storyId: design.storyId,
    components: design.components.map((item) => ({
      componentType: item.componentType,
      apiName: item.apiName,
      parentObjectApiName: item.parentObjectApiName,
      rationale: clip(item.rationale, 200),
    })),
    implementationApproach: {
      summary: clip(approach.summary, 1500),
      whatNeedsToBeImplemented: clip(approach.whatNeedsToBeImplemented, 3000),
      securityConsiderations: approach.securityConsiderations?.slice(0, 5),
      governorLimitConsiderations: approach.governorLimitConsiderations?.slice(0, 5),
    },
    acceptanceCriteriaMappings: (design.acceptanceCriteriaMappings ?? []).slice(0, 10).map((item) => ({
      criterion: clip(item.criterion, 200),
      technicalImplementation: clip(item.technicalImplementation, 400),
    })),
  });
}

/** Retries once, since a second attempt often succeeds after a timeout or malformed output. */
async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      const status = error instanceof AppError ? error.statusCode : 500;
      if (attempt >= ATTEMPTS || status === 401 || status === 429) throw error;
    }
  }
}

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

      const apexSnapshotId = inventory.snapshotRefs.find((item) => item.snapshotKind === "apex_metadata")?.snapshotId;
      let artifactCount = 0;
      let requested = 0;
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

        const apexComponents = componentsForCategory(design.result, "apex");
        const existingNames = apexComponents
          .filter((item) => actions.get(item.apiName) !== "create")
          .map((item) => item.apiName);
        const originalByApiName = new Map<string, string>();
        if (apexSnapshotId && existingNames.length > 0) {
          const filter = { snapshotId: apexSnapshotId, name: { $in: existingNames } };
          const [classMeta, triggerMeta] = await Promise.all([
            SalesforceApexClassMetadata.find(filter).select("name salesforceId").lean(),
            SalesforceApexTriggerMetadata.find(filter).select("name salesforceId").lean(),
          ]);
          const nameBySalesforceId = new Map(
            [...classMeta, ...triggerMeta].map((item) => [item.salesforceId, item.name]),
          );
          const sources = await SalesforceApexSourceCode.find({
            workspaceId: job.workspaceId,
            snapshotId: apexSnapshotId,
            salesforceId: { $in: [...nameBySalesforceId.keys()] },
          })
            .select("+body salesforceId")
            .lean();
          for (const source of sources) {
            const name = nameBySalesforceId.get(source.salesforceId);
            if (name && source.body) originalByApiName.set(name, source.body);
          }
        }
        const changed = [...originalByApiName].filter(([name]) => actions.get(name) === "propose_change");

        const context = {
          projectName: project.projectName,
          projectPrompt: project.projectPrompt,
          storyJson: JSON.stringify({
            storyId: story.storyId,
            title: story.title,
            statement: story.statement,
            acceptanceCriteria: story.acceptanceCriteria,
          }),
          designJson: designForPrompt(design.result),
          inventoryJson: relevantInventory(inventory, design.result),
          existingSourceJson:
            changed.length > 0
              ? JSON.stringify(changed.map(([apiName, body]) => ({ apiName, bodyPreview: body.slice(0, 8000) })))
              : undefined,
          apiVersion: deps.env.SALESFORCE_API_VERSION,
        };

        // A retry after a partial failure only fills in what is missing.
        const done = job.forceRegenerate
          ? []
          : await ProjectGeneratedArtifact.find({
              workspaceId: job.workspaceId,
              projectId: job.projectId,
              technicalDesignId: design._id,
              sourceFingerprint: job.sourceFingerprint,
            }).select("category");
        artifactCount += done.length;
        const finished = new Set(done.map((item) => item.category));
        const errors: string[] = [];

        // Categories run side by side and each is saved as soon as it is ready.
        await Promise.all(
          GENERATORS.map(async ({ category, label, generate }) => {
            const components = componentsForCategory(design.result, category);
            requested += components.length;
            if (components.length === 0 || finished.has(category)) return;
            try {
              const files = await withRetry(() => generate({ client, context, components, actions }));
              for (const file of files) {
                file.content = formatSource(file.content, file.language);
                if (file.action === "propose_change" && !file.originalContent) {
                  file.originalContent = originalByApiName.get(file.apiName);
                }
              }
              const saved = await persistFiles({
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
              artifactCount += saved;
              await ProjectCodeGenerationJob.updateOne({ _id: job._id }, { $set: { artifactCount } });
            } catch (error) {
              const message = redactSecrets(
                error instanceof Error ? error.message : "Code generation failed",
                [selected.apiKey],
              );
              errors.push(`${label}: ${message}`);
              deps.logger?.error(
                { jobId, storyId: story.storyId, category, error: message },
                "Code generation failed for design",
              );
            }
          }),
        );
        if (errors.length > 0) {
          failures += errors.length;
          lastError = errors.join("; ");
        }
      }

      if (artifactCount === 0 && (failures > 0 || requested > 0)) {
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

  return {
    async run(jobId: string) {
      const heartbeat = setInterval(() => {
        void ProjectCodeGenerationJob.collection.updateOne(
          { _id: new mongoose.Types.ObjectId(jobId), status: "processing" },
          { $set: { updatedAt: new Date() } },
        ).catch(() => undefined);
      }, HEARTBEAT_MS);
      heartbeat.unref();
      try {
        await run(jobId);
      } finally {
        clearInterval(heartbeat);
      }
    },
  };
}
