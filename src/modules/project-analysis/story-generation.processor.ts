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
import { Project } from "../projects/project.model.js";
import { ProjectRequirementAnalysis } from "./models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "./models/project-story-generation.model.js";
import { ProjectTechnicalDesign } from "./models/project-technical-design.model.js";
import { ProjectUserStory } from "./models/project-user-story.model.js";
import {
  buildUserStoryPrompt,
  parseUserStoryResponse,
} from "./project-analysis.prompt.js";

export type StoryGenerationProcessorDeps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

export function createStoryGenerationProcessor(deps: StoryGenerationProcessorDeps) {
  async function failJob(jobId: string, errorCode: string, errorMessage: string) {
    await ProjectStoryGeneration.updateOne(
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
    const job = await ProjectStoryGeneration.findOneAndUpdate(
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

      const analysis = await ProjectRequirementAnalysis.findOne({
        _id: job.analysisJobId,
        workspaceId: job.workspaceId,
        projectId: job.projectId,
        status: "completed",
      });
      if (!analysis) {
        throw new AppError("Completed requirement analysis is required before generating stories", 400);
      }

      const client = deps.createClaude
        ? deps.createClaude({ apiKey: selected.apiKey, model: selected.model })
        : createAnalysisAiClient(deps.env, selected);

      const prompt = buildUserStoryPrompt({
        projectName: project.projectName,
        projectPrompt: project.projectPrompt,
        analysisJson: JSON.stringify(analysis.result),
      });
      const stories = parseUserStoryResponse(await client.completeJson(prompt));

      // Approved and manually added stories survive regeneration.
      const kept = await ProjectUserStory.find({
        workspaceId: job.workspaceId,
        projectId: job.projectId,
        $or: [{ status: "approved" }, { generationJobId: null }],
      }).select("storyId title");
      const keptTitles = new Set(kept.map((item) => item.title.trim().toLowerCase()));
      const newStories = stories.filter(
        (story) => !keptTitles.has(story.title.trim().toLowerCase()),
      );
      const requirements = [
        ...analysis.result.businessRequirements,
        ...analysis.result.functionalRequirements,
        ...analysis.result.nonFunctionalRequirements,
        ...analysis.result.businessRules,
        ...analysis.result.integrations,
        ...analysis.result.technicalConstraints,
      ];
      const fallbackFeature = (related: string[]) =>
        requirements
          .find((item) => related.includes(item.id))
          ?.title.slice(0, 200)
          .trim();
      const designed = await ProjectTechnicalDesign.find({
        workspaceId: job.workspaceId,
        projectId: job.projectId,
      }).select("storyId");
      const usedIds = new Set([...kept, ...designed].map((item) => item.storyId));
      let nextNumber = 1;
      const nextStoryId = () => {
        let candidate = `US-${String(nextNumber).padStart(3, "0")}`;
        while (usedIds.has(candidate)) {
          nextNumber += 1;
          candidate = `US-${String(nextNumber).padStart(3, "0")}`;
        }
        usedIds.add(candidate);
        nextNumber += 1;
        return candidate;
      };

      await ProjectUserStory.deleteMany({
        workspaceId: job.workspaceId,
        projectId: job.projectId,
        status: { $in: ["draft", "rejected"] },
        generationJobId: { $ne: null },
      });

      if (newStories.length > 0) {
        await ProjectUserStory.insertMany(
          newStories.map((story) => ({
            workspaceId: job.workspaceId,
            projectId: job.projectId,
            generationJobId: job._id,
            analysisJobId: analysis._id,
            storyId: usedIds.has(story.storyId) ? nextStoryId() : (usedIds.add(story.storyId), story.storyId),
            feature: story.feature ?? fallbackFeature(story.relatedRequirements),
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
            status: "draft",
          })),
        );
      }

      await ProjectStoryGeneration.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "completed",
            completedAt: new Date(),
            storyCount: newStories.length,
            modelId: selected.model,
            provider: selected.provider,
          },
        },
      );
    } catch (error) {
      const message = redactSecrets(
        error instanceof Error ? error.message : "User story generation failed",
        [selected.apiKey],
      );
      deps.logger?.error({ jobId, error: message }, "Project user story generation failed");
      await failJob(
        jobId,
        error instanceof AppError ? String(error.statusCode) : "STORY_GENERATION_FAILED",
        message,
      );
    }
  }

  return { run };
}
