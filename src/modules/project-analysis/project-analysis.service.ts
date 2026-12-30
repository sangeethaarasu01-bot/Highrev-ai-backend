import { createHash } from "node:crypto";
import mongoose from "mongoose";
import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import type { ClaudeClient } from "../organization-analysis/claude.client.js";
import { createInProcessMetadataQueue } from "../salesforce/metadata/metadata-queue.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import type { ProjectDocumentStorage } from "../projects/project-document-storage.js";
import { Project } from "../projects/project.model.js";
import { createDocumentExtractionProcessor } from "./document-extraction.processor.js";
import {
  summarizeExtractionStatus,
  toPublicDocumentExtraction,
  toPublicRequirementAnalysis,
  toPublicStoryGeneration,
  toPublicTechnicalDesign,
  toPublicTechnicalDesignJob,
  toPublicTechnicalDesignVersion,
  toPublicUserStory,
} from "./project-analysis.mapper.js";
import type {
  CreateUserStoryInput,
  StartTechnicalDesignInput,
  UpdateTechnicalDesignInput,
  UpdateUserStoryInput,
} from "./project-analysis.validation.js";
import { ProjectDocumentExtraction } from "./models/project-document-extraction.model.js";
import { ProjectRequirementAnalysis } from "./models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "./models/project-story-generation.model.js";
import { ProjectTechnicalDesign } from "./models/project-technical-design.model.js";
import { ProjectTechnicalDesignJob } from "./models/project-technical-design-job.model.js";
import { ProjectTechnicalDesignVersion } from "./models/project-technical-design-version.model.js";
import { ProjectUserStory } from "./models/project-user-story.model.js";
import { createRequirementAnalysisProcessor } from "./requirement-analysis.processor.js";
import { createStoryGenerationProcessor } from "./story-generation.processor.js";
import { createTechnicalDesignProcessor } from "./technical-design.processor.js";
import { ProjectCodeGenerationJob } from "../code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../code-generation/models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "../code-generation/models/project-generated-artifact-version.model.js";
import { SalesforceMetadataSnapshot } from "../salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { StoryWorkspace } from "../story-workspace/story-workspace.model.js";

export type ProjectAnalysisServiceDeps = {
  env: Env;
  logger?: Logger;
  storage: ProjectDocumentStorage;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function createProjectAnalysisService(deps: ProjectAnalysisServiceDeps) {
  const extractionQueue = createInProcessMetadataQueue(
    createDocumentExtractionProcessor({
      storage: deps.storage,
      logger: deps.logger,
    }),
  );
  const analysisQueue = createInProcessMetadataQueue(
    createRequirementAnalysisProcessor(deps),
  );
  const storyQueue = createInProcessMetadataQueue(
    createStoryGenerationProcessor(deps),
  );
  const technicalDesignQueue = createInProcessMetadataQueue(
    createTechnicalDesignProcessor(deps),
  );

  async function loadProject(userId: string, workspaceId: string, projectId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (!mongoose.isValidObjectId(projectId)) {
      throw new AppError("Project not found", 404);
    }
    const project = await Project.findOne({ _id: projectId, workspaceId });
    if (!project) {
      throw new AppError("Project not found", 404);
    }
    return project;
  }

  async function startDocumentProcessing(
    userId: string,
    workspaceId: string,
    projectId: string,
  ) {
    const project = await loadProject(userId, workspaceId, projectId);
    const currentIds = new Set(project.documents.map((item) => item._id.toString()));

    await ProjectDocumentExtraction.deleteMany({
      workspaceId,
      projectId,
      documentId: { $nin: [...currentIds] },
    });

    for (const document of project.documents) {
      const existing = await ProjectDocumentExtraction.findOne({
        workspaceId,
        projectId,
        documentId: document._id,
      });
      if (existing?.status === "completed") {
        continue;
      }
      await ProjectDocumentExtraction.findOneAndUpdate(
        { workspaceId, projectId, documentId: document._id },
        {
          $set: {
            originalName: document.originalName,
            status: "pending",
            extractedText: "",
            charCount: 0,
            textHash: undefined,
            errorMessage: undefined,
            errorCode: undefined,
            startedAt: undefined,
            completedAt: undefined,
            failedAt: undefined,
          },
          $setOnInsert: {
            workspaceId,
            projectId,
            documentId: document._id,
          },
        },
        { upsert: true, new: true },
      );
    }

    const extractions = await ProjectDocumentExtraction.find({ workspaceId, projectId }).sort({
      originalName: 1,
    });
    if (extractions.some((item) => item.status === "pending")) {
      await extractionQueue.enqueue(project._id.toString());
    }

    return {
      status: summarizeExtractionStatus(extractions),
      documents: extractions.map(toPublicDocumentExtraction),
    };
  }

  async function getDocumentProcessing(
    userId: string,
    workspaceId: string,
    projectId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const extractions = await ProjectDocumentExtraction.find({ workspaceId, projectId }).sort({
      originalName: 1,
    });
    return {
      status: summarizeExtractionStatus(extractions),
      documents: extractions.map(toPublicDocumentExtraction),
    };
  }

  async function startRequirementAnalysis(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: { salesforceConnectionId?: string },
  ) {
    const project = await loadProject(userId, workspaceId, projectId);
    const extractions = await ProjectDocumentExtraction.find({ workspaceId, projectId });
    const extractionStatus = summarizeExtractionStatus(extractions);
    if (extractionStatus === "processing") {
      throw new AppError("Document processing is still running", 409);
    }

    let salesforceConnectionId: string | undefined;
    if (input.salesforceConnectionId) {
      if (!mongoose.isValidObjectId(input.salesforceConnectionId)) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }
      const connection = await SalesforceConnection.findOne({
        _id: input.salesforceConnectionId,
        workspaceId,
        connectionStatus: { $ne: "revoked" },
      });
      if (!connection) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }
      salesforceConnectionId = connection._id.toString();
    } else {
      const connection = await SalesforceConnection.findOne({
        workspaceId,
        connectionStatus: "active",
      }).sort({ lastConnectedAt: -1 });
      salesforceConnectionId = connection?._id.toString();
    }

    const sourceFingerprint = fingerprint({
      projectName: project.projectName,
      projectPrompt: project.projectPrompt,
      documents: extractions
        .filter((item) => item.status === "completed")
        .map((item) => ({
          documentId: item.documentId.toString(),
          textHash: item.textHash,
        })),
      salesforceConnectionId: salesforceConnectionId ?? null,
    });

    const reusable = await ProjectRequirementAnalysis.findOne({
      workspaceId,
      projectId,
      sourceFingerprint,
      status: { $in: ["pending", "processing", "completed"] },
    }).sort({ createdAt: -1 });
    if (reusable) {
      return toPublicRequirementAnalysis(reusable);
    }

    const job = await ProjectRequirementAnalysis.create({
      workspaceId,
      projectId,
      createdBy: userId,
      status: "pending",
      sourceFingerprint,
      salesforceConnectionId,
    });
    await analysisQueue.enqueue(job._id.toString());
    return toPublicRequirementAnalysis(job);
  }

  async function getRequirementAnalysis(
    userId: string,
    workspaceId: string,
    projectId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const job = await ProjectRequirementAnalysis.findOne({ workspaceId, projectId }).sort({
      createdAt: -1,
    });
    return job ? toPublicRequirementAnalysis(job) : null;
  }

  async function generateUserStories(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: { force?: boolean } = {},
  ) {
    await loadProject(userId, workspaceId, projectId);
    const analysis = await ProjectRequirementAnalysis.findOne({
      workspaceId,
      projectId,
      status: "completed",
    }).sort({ createdAt: -1 });
    if (!analysis) {
      throw new AppError("Completed requirement analysis is required before generating stories", 400);
    }

    const sourceFingerprint = fingerprint({
      analysisJobId: analysis._id.toString(),
      result: analysis.result,
    });

    const reusable = await ProjectStoryGeneration.findOne({
      workspaceId,
      projectId,
      analysisJobId: analysis._id,
      sourceFingerprint,
      status: {
        $in: input.force ? ["pending", "processing"] : ["pending", "processing", "completed"],
      },
    }).sort({ createdAt: -1 });
    if (reusable) {
      return toPublicStoryGeneration(reusable);
    }

    const job = await ProjectStoryGeneration.create({
      workspaceId,
      projectId,
      analysisJobId: analysis._id,
      createdBy: userId,
      status: "pending",
      sourceFingerprint,
    });
    await storyQueue.enqueue(job._id.toString());
    return toPublicStoryGeneration(job);
  }

  async function getStoryGeneration(
    userId: string,
    workspaceId: string,
    projectId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const job = await ProjectStoryGeneration.findOne({ workspaceId, projectId }).sort({
      createdAt: -1,
    });
    return job ? toPublicStoryGeneration(job) : null;
  }

  async function listUserStories(
    userId: string,
    workspaceId: string,
    projectId: string,
    status?: "draft" | "approved" | "rejected",
  ) {
    await loadProject(userId, workspaceId, projectId);
    const filter: Record<string, unknown> = { workspaceId, projectId };
    if (status) {
      filter.status = status;
    }
    const stories = await ProjectUserStory.find(filter).sort({ storyId: 1 });
    return stories.map(toPublicUserStory);
  }

  async function getUserStory(
    userId: string,
    workspaceId: string,
    projectId: string,
    storyId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(storyId)) {
      throw new AppError("User story not found", 404);
    }
    const story = await ProjectUserStory.findOne({ _id: storyId, workspaceId, projectId });
    if (!story) {
      throw new AppError("User story not found", 404);
    }
    return toPublicUserStory(story);
  }

  async function createUserStory(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: CreateUserStoryInput,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const analysis = await ProjectRequirementAnalysis.findOne({
      workspaceId,
      projectId,
      status: "completed",
    }).sort({ createdAt: -1 });

    for (let attempt = 0; ; attempt += 1) {
      const [stories, designs] = await Promise.all([
        ProjectUserStory.find({ workspaceId, projectId }).select("storyId"),
        ProjectTechnicalDesign.find({ workspaceId, projectId }).select("storyId"),
      ]);
      const highest = [...stories, ...designs].reduce((max, item) => {
        const match = /^US-(\d+)$/.exec(item.storyId);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0);
      try {
        const story = await ProjectUserStory.create({
          ...input,
          feature: input.feature || undefined,
          workspaceId,
          projectId,
          analysisJobId: analysis?._id,
          storyId: `US-${String(highest + 1).padStart(3, "0")}`,
          status: "draft",
        });
        return toPublicUserStory(story);
      } catch (error) {
        const duplicate = (error as { code?: number }).code === 11000;
        if (!duplicate || attempt >= 4) {
          throw error;
        }
      }
    }
  }

  async function deleteUserStory(
    userId: string,
    workspaceId: string,
    projectId: string,
    storyId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(storyId)) {
      throw new AppError("User story not found", 404);
    }
    const story = await ProjectUserStory.findOne({ _id: storyId, workspaceId, projectId });
    if (!story) {
      throw new AppError("User story not found", 404);
    }
    const scope = { workspaceId, projectId, userStoryId: story._id };
    const design = await ProjectTechnicalDesign.findOne(scope).select("_id");
    const running = { workspaceId, projectId, status: { $in: ["pending", "processing"] } };
    const busy =
      (await ProjectTechnicalDesignJob.exists({ ...running, userStoryIds: story._id })) ||
      (design &&
        (await ProjectCodeGenerationJob.exists({
          ...running,
          technicalDesignIds: design._id,
        })));
    if (busy) {
      throw new AppError("Wait for generation to finish before deleting this user story", 409);
    }

    const artifactIds = await ProjectGeneratedArtifact.find(scope).distinct("_id");
    await ProjectGeneratedArtifactVersion.deleteMany({
      workspaceId,
      projectId,
      artifactId: { $in: artifactIds },
    });
    await ProjectGeneratedArtifact.deleteMany(scope);
    await ProjectTechnicalDesignVersion.deleteMany(scope);
    await ProjectTechnicalDesign.deleteMany(scope);
    await StoryWorkspace.deleteMany(scope);
    await story.deleteOne();
  }

  async function updateUserStory(
    userId: string,
    workspaceId: string,
    projectId: string,
    storyId: string,
    input: UpdateUserStoryInput,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(storyId)) {
      throw new AppError("User story not found", 404);
    }
    const story = await ProjectUserStory.findOne({ _id: storyId, workspaceId, projectId });
    if (!story) {
      throw new AppError("User story not found", 404);
    }
    if (input.feature !== undefined) story.feature = input.feature || undefined;
    if (input.title !== undefined) story.title = input.title;
    if (input.description !== undefined) story.description = input.description;
    if (input.userRole !== undefined) story.userRole = input.userRole;
    if (input.statement !== undefined) story.statement = input.statement;
    if (input.acceptanceCriteria !== undefined) {
      story.acceptanceCriteria = input.acceptanceCriteria;
    }
    if (input.priority !== undefined) story.priority = input.priority;
    if (input.relatedRequirements !== undefined) {
      story.relatedRequirements = input.relatedRequirements;
    }
    if (input.dependencies !== undefined) story.dependencies = input.dependencies;
    if (input.salesforceComponents !== undefined) {
      story.salesforceComponents = input.salesforceComponents;
    }
    if (input.assumptions !== undefined) story.assumptions = input.assumptions;
    story.editedAt = new Date();
    await story.save();
    return toPublicUserStory(story);
  }

  async function setStoryStatus(
    userId: string,
    workspaceId: string,
    projectId: string,
    storyId: string,
    status: "approved" | "rejected",
    reviewNote?: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(storyId)) {
      throw new AppError("User story not found", 404);
    }
    const story = await ProjectUserStory.findOne({ _id: storyId, workspaceId, projectId });
    if (!story) {
      throw new AppError("User story not found", 404);
    }
    story.status = status;
    story.reviewNote = reviewNote;
    story.reviewedAt = new Date();
    story.reviewedBy = new mongoose.Types.ObjectId(userId);
    await story.save();
    return toPublicUserStory(story);
  }

  async function resolveSalesforceConnectionId(
    workspaceId: string,
    requestedId?: string,
  ) {
    if (requestedId) {
      if (!mongoose.isValidObjectId(requestedId)) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }
      const connection = await SalesforceConnection.findOne({
        _id: requestedId,
        workspaceId,
        connectionStatus: { $ne: "revoked" },
      });
      if (!connection) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }
      return connection._id.toString();
    }
    const connection = await SalesforceConnection.findOne({
      workspaceId,
      connectionStatus: "active",
    }).sort({ lastConnectedAt: -1 });
    return connection?._id.toString();
  }

  async function snapshotFingerprint(workspaceId: string, salesforceConnectionId?: string) {
    if (!salesforceConnectionId) {
      return null;
    }
    const snapshots = await SalesforceMetadataSnapshot.find({
      workspaceId,
      salesforceConnectionId,
      status: { $in: ["completed", "failed_partial"] },
    })
      .sort({ snapshotKind: 1, version: -1 })
      .select("snapshotKind version status");
    const latestByKind = new Map<string, { version: number; status: string }>();
    for (const snapshot of snapshots) {
      if (!latestByKind.has(snapshot.snapshotKind)) {
        latestByKind.set(snapshot.snapshotKind, {
          version: snapshot.version,
          status: snapshot.status,
        });
      }
    }
    return [...latestByKind.entries()].map(([kind, value]) => ({
      kind,
      version: value.version,
      status: value.status,
    }));
  }

  async function startTechnicalDesignGeneration(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: StartTechnicalDesignInput,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const filter: Record<string, unknown> = {
      workspaceId,
      projectId,
      status: "approved",
    };
    if (input.storyIds?.length) {
      const invalid = input.storyIds.filter((id) => !mongoose.isValidObjectId(id));
      if (invalid.length > 0) {
        throw new AppError("User story not found", 404);
      }
      const requested = await ProjectUserStory.find({
        _id: { $in: input.storyIds },
        workspaceId,
        projectId,
      });
      if (requested.length !== input.storyIds.length) {
        throw new AppError("User story not found", 404);
      }
      const notApproved = requested.filter((story) => story.status !== "approved");
      if (notApproved.length > 0) {
        throw new AppError(
          "Only approved user stories can enter technical design generation",
          400,
        );
      }
      filter._id = { $in: input.storyIds };
    }

    const stories = await ProjectUserStory.find(filter).sort({ storyId: 1 });
    if (stories.length === 0) {
      throw new AppError(
        "Only approved user stories can enter technical design generation",
        400,
      );
    }

    const analysis = await ProjectRequirementAnalysis.findOne({
      workspaceId,
      projectId,
      status: "completed",
    }).sort({ createdAt: -1 });
    if (!analysis) {
      throw new AppError(
        "Completed requirement analysis is required before technical design",
        400,
      );
    }

    const salesforceConnectionId = await resolveSalesforceConnectionId(
      workspaceId,
      input.salesforceConnectionId,
    );
    const sourceFingerprint = fingerprint({
      analysisJobId: analysis._id.toString(),
      stories: stories.map((story) => ({
        id: story._id.toString(),
        storyId: story.storyId,
        updatedAt: story.updatedAt.toISOString(),
        title: story.title,
        description: story.description,
        acceptanceCriteria: story.acceptanceCriteria,
        statement: story.statement,
      })),
      salesforceConnectionId: salesforceConnectionId ?? null,
      snapshots: await snapshotFingerprint(workspaceId, salesforceConnectionId),
    });

    const reusable = await ProjectTechnicalDesignJob.findOne({
      workspaceId,
      projectId,
      sourceFingerprint,
      forceRegenerate: false,
      status: { $in: ["pending", "processing", "completed"] },
    }).sort({ createdAt: -1 });
    if (reusable) {
      return toPublicTechnicalDesignJob(reusable);
    }

    const job = await ProjectTechnicalDesignJob.create({
      workspaceId,
      projectId,
      createdBy: userId,
      status: "pending",
      sourceFingerprint,
      salesforceConnectionId,
      userStoryIds: stories.map((story) => story._id),
      forceRegenerate: false,
    });
    await technicalDesignQueue.enqueue(job._id.toString());
    return toPublicTechnicalDesignJob(job);
  }

  async function getTechnicalDesignGeneration(
    userId: string,
    workspaceId: string,
    projectId: string,
    storyId?: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const filter: Record<string, unknown> = { workspaceId, projectId };
    if (storyId) {
      if (!mongoose.isValidObjectId(storyId)) {
        throw new AppError("User story not found", 404);
      }
      filter.userStoryIds = storyId;
    }
    const job = await ProjectTechnicalDesignJob.findOne(filter).sort({
      createdAt: -1,
    });
    return job ? toPublicTechnicalDesignJob(job) : null;
  }

  async function listTechnicalDesigns(
    userId: string,
    workspaceId: string,
    projectId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const designs = await ProjectTechnicalDesign.find({ workspaceId, projectId }).sort({
      storyId: 1,
    });
    return designs.map(toPublicTechnicalDesign);
  }

  async function loadTechnicalDesign(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(designId)) {
      throw new AppError("Technical design not found", 404);
    }
    const design = await ProjectTechnicalDesign.findOne({
      _id: designId,
      workspaceId,
      projectId,
    });
    if (!design) {
      throw new AppError("Technical design not found", 404);
    }
    return design;
  }

  async function getTechnicalDesign(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId: string,
  ) {
    const design = await loadTechnicalDesign(userId, workspaceId, projectId, designId);
    const versions = await ProjectTechnicalDesignVersion.find({
      workspaceId,
      projectId,
      designId: design._id,
    }).sort({ version: -1 });
    return {
      design: toPublicTechnicalDesign(design),
      versions: versions.map(toPublicTechnicalDesignVersion),
    };
  }

  async function getTechnicalDesignByStory(
    userId: string,
    workspaceId: string,
    projectId: string,
    storyId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(storyId)) {
      throw new AppError("Technical design not found", 404);
    }
    const design = await ProjectTechnicalDesign.findOne({
      workspaceId,
      projectId,
      userStoryId: storyId,
    });
    if (!design) {
      throw new AppError("Technical design not found", 404);
    }
    return toPublicTechnicalDesign(design);
  }

  async function updateTechnicalDesign(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId: string,
    input: UpdateTechnicalDesignInput,
  ) {
    const design = await loadTechnicalDesign(userId, workspaceId, projectId, designId);
    if (input.implementationSummary !== undefined) {
      design.result.implementationApproach.summary = input.implementationSummary;
    }
    if (input.whatNeedsToBeImplemented !== undefined) {
      design.result.implementationApproach.whatNeedsToBeImplemented =
        input.whatNeedsToBeImplemented;
    }
    if (input.dependencies !== undefined) {
      design.result.implementationApproach.dependencies = input.dependencies;
    }
    if (input.executionSequence !== undefined) {
      design.result.implementationApproach.executionSequence = input.executionSequence;
    }
    if (input.technicalConsiderations !== undefined) {
      design.result.implementationApproach.technicalConsiderations =
        input.technicalConsiderations;
    }
    if (input.securityConsiderations !== undefined) {
      design.result.implementationApproach.securityConsiderations =
        input.securityConsiderations;
    }
    if (input.governorLimitConsiderations !== undefined) {
      design.result.implementationApproach.governorLimitConsiderations =
        input.governorLimitConsiderations;
    }
    if (input.potentialRisks !== undefined) {
      design.result.implementationApproach.potentialRisks = input.potentialRisks;
    }
    if (input.assumptions !== undefined) {
      design.result.assumptions = input.assumptions;
    }
    if (input.missingSalesforceFields !== undefined) {
      design.result.missingInformation.missingSalesforceFields = input.missingSalesforceFields;
    }
    if (input.unclearBusinessRules !== undefined) {
      design.result.missingInformation.unclearBusinessRules = input.unclearBusinessRules;
    }
    if (input.missingPermissions !== undefined) {
      design.result.missingInformation.missingPermissions = input.missingPermissions;
    }
    if (input.unclearAutomationConditions !== undefined) {
      design.result.missingInformation.unclearAutomationConditions =
        input.unclearAutomationConditions;
    }
    if (input.ambiguousRequirements !== undefined) {
      design.result.missingInformation.ambiguousRequirements = input.ambiguousRequirements;
    }
    design.editedAt = new Date();
    design.markModified("result");
    await design.save();
    return toPublicTechnicalDesign(design);
  }

  async function setTechnicalDesignStatus(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId: string,
    status: "approved" | "rejected",
    reviewNote?: string,
  ) {
    const design = await loadTechnicalDesign(userId, workspaceId, projectId, designId);
    design.status = status;
    design.reviewNote = reviewNote;
    design.reviewedAt = new Date();
    design.reviewedBy = new mongoose.Types.ObjectId(userId);
    await design.save();
    return toPublicTechnicalDesign(design);
  }

  async function reopenTechnicalDesign(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId: string,
  ) {
    const design = await loadTechnicalDesign(userId, workspaceId, projectId, designId);
    const generating = await ProjectCodeGenerationJob.exists({
      workspaceId,
      projectId,
      technicalDesignIds: design._id,
      status: { $in: ["pending", "processing"] },
    });
    if (generating) {
      throw new AppError("Wait for code generation to finish before editing the design", 409);
    }
    design.status = "draft";
    design.reviewNote = undefined;
    design.reviewedAt = undefined;
    design.reviewedBy = undefined;
    await design.save();
    return toPublicTechnicalDesign(design);
  }

  async function regenerateTechnicalDesign(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId: string,
    input: { salesforceConnectionId?: string },
  ) {
    const design = await loadTechnicalDesign(userId, workspaceId, projectId, designId);
    const story = await ProjectUserStory.findOne({
      _id: design.userStoryId,
      workspaceId,
      projectId,
    });
    if (!story || story.status !== "approved") {
      throw new AppError(
        "Only approved user stories can enter technical design generation",
        400,
      );
    }
    const analysis = await ProjectRequirementAnalysis.findOne({
      workspaceId,
      projectId,
      status: "completed",
    }).sort({ createdAt: -1 });
    if (!analysis) {
      throw new AppError(
        "Completed requirement analysis is required before technical design",
        400,
      );
    }
    const salesforceConnectionId = await resolveSalesforceConnectionId(
      workspaceId,
      input.salesforceConnectionId,
    );
    const sourceFingerprint = fingerprint({
      analysisJobId: analysis._id.toString(),
      stories: [
        {
          id: story._id.toString(),
          storyId: story.storyId,
          updatedAt: story.updatedAt.toISOString(),
          title: story.title,
          description: story.description,
          acceptanceCriteria: story.acceptanceCriteria,
          statement: story.statement,
        },
      ],
      salesforceConnectionId: salesforceConnectionId ?? null,
      snapshots: await snapshotFingerprint(workspaceId, salesforceConnectionId),
      regenerateAt: new Date().toISOString(),
    });
    const job = await ProjectTechnicalDesignJob.create({
      workspaceId,
      projectId,
      createdBy: userId,
      status: "pending",
      sourceFingerprint,
      salesforceConnectionId,
      userStoryIds: [story._id],
      forceRegenerate: true,
    });
    await technicalDesignQueue.enqueue(job._id.toString());
    return toPublicTechnicalDesignJob(job);
  }

  return {
    startDocumentProcessing,
    getDocumentProcessing,
    startRequirementAnalysis,
    getRequirementAnalysis,
    generateUserStories,
    getStoryGeneration,
    listUserStories,
    getUserStory,
    createUserStory,
    deleteUserStory,
    updateUserStory,
    setStoryStatus,
    startTechnicalDesignGeneration,
    getTechnicalDesignGeneration,
    listTechnicalDesigns,
    getTechnicalDesign,
    getTechnicalDesignByStory,
    updateTechnicalDesign,
    setTechnicalDesignStatus,
    reopenTechnicalDesign,
    regenerateTechnicalDesign,
  };
}
