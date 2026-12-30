/**
 * Live-verifies document extraction, requirement analysis, and story generation.
 * Usage: npx tsx scripts/live-project-analysis-verify.ts
 */
import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { Project } from "../src/modules/projects/project.model.js";
import { createFilesystemProjectDocumentStorage } from "../src/modules/projects/project-document-storage.js";
import { createDocumentExtractionProcessor } from "../src/modules/project-analysis/document-extraction.processor.js";
import { createRequirementAnalysisProcessor } from "../src/modules/project-analysis/requirement-analysis.processor.js";
import { createStoryGenerationProcessor } from "../src/modules/project-analysis/story-generation.processor.js";
import { ProjectDocumentExtraction } from "../src/modules/project-analysis/models/project-document-extraction.model.js";
import { ProjectRequirementAnalysis } from "../src/modules/project-analysis/models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "../src/modules/project-analysis/models/project-story-generation.model.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { resolveAnalysisAiProvider } from "../src/modules/organization-analysis/analysis-ai.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);

  const workspace = await Workspace.findOne({ status: "active" }).lean();
  if (!workspace) {
    console.log(JSON.stringify({ error: "no_active_workspace" }));
    await disconnectDatabase(logger);
    return;
  }

  let selectedProvider: string | undefined;
  let selectedModel: string | undefined;
  try {
    const selected = resolveAnalysisAiProvider(env);
    selectedProvider = selected.provider;
    selectedModel = selected.model;
  } catch {
    selectedProvider = env.AI_PROVIDER;
  }

  const storage = createFilesystemProjectDocumentStorage(env.PROJECT_DOCUMENT_STORAGE_DIR);
  const stored = await storage.store({
    workspaceId: workspace._id.toString(),
    extension: ".txt",
    buffer: Buffer.from(
      [
        "Project: CPQ Subscription Billing",
        "Business need: Sales must quote annual and monthly subscriptions.",
        "Users: Sales Rep and Sales Manager.",
        "Functional requirement: Create a quote from a subscription product.",
        "Business rule: Annual subscriptions receive a 10 percent discount.",
        "Missing: The product catalog has not been attached.",
      ].join("\n"),
      "utf8",
    ),
  });

  const project = await Project.create({
    projectName: "Phase 2 Live Verification",
    projectPrompt:
      "Implement Salesforce CPQ subscription quoting for annual and monthly products. Do not invent a product catalog.",
    status: "active",
    workspaceId: workspace._id,
    createdBy: workspace.ownerId,
    documents: [
      {
        originalName: "cpq-brief.txt",
        storageKey: stored.storageKey,
        mimeType: "text/plain",
        fileSize: stored.byteLength,
        uploadedAt: new Date(),
      },
    ],
  });

  const documentId = project.documents[0]?._id;
  if (!documentId) {
    throw new Error("Project document was not created");
  }

  await ProjectDocumentExtraction.create({
    workspaceId: workspace._id,
    projectId: project._id,
    documentId,
    originalName: "cpq-brief.txt",
    status: "pending",
  });

  const extractionProcessor = createDocumentExtractionProcessor({ storage, logger });
  await extractionProcessor.run(project._id.toString());
  const extraction = await ProjectDocumentExtraction.findOne({
    projectId: project._id,
    documentId,
  }).lean();

  const analysisJob = await ProjectRequirementAnalysis.create({
    workspaceId: workspace._id,
    projectId: project._id,
    createdBy: workspace.ownerId,
    status: "pending",
    sourceFingerprint: `live-${project._id.toString()}`,
  });
  const analysisProcessor = createRequirementAnalysisProcessor({ env, logger });
  await analysisProcessor.run(analysisJob._id.toString());
  const analysisAfter = await ProjectRequirementAnalysis.findById(analysisJob._id).lean();

  const storyJob = await ProjectStoryGeneration.create({
    workspaceId: workspace._id,
    projectId: project._id,
    analysisJobId: analysisJob._id,
    createdBy: workspace.ownerId,
    status: "pending",
    sourceFingerprint: `live-stories-${project._id.toString()}`,
  });
  const storyProcessor = createStoryGenerationProcessor({ env, logger });
  await storyProcessor.run(storyJob._id.toString());
  const storyAfter = await ProjectStoryGeneration.findById(storyJob._id).lean();
  const stories = await ProjectUserStory.find({
    projectId: project._id,
  })
    .select("storyId title status statement priority")
    .lean();

  console.log(
    JSON.stringify(
      {
        projectId: project._id.toString(),
        aiProvider: selectedProvider,
        modelConfigured: Boolean(selectedModel),
        extraction: {
          status: extraction?.status,
          charCount: extraction?.charCount,
          hasText: Boolean(extraction?.extractedText?.includes("subscription")),
        },
        analysis: {
          status: analysisAfter?.status,
          modelId: analysisAfter?.modelId,
          errorCode: analysisAfter?.errorCode,
          businessRequirementCount: analysisAfter?.result?.businessRequirements.length ?? 0,
          missingInformationCount: analysisAfter?.result?.missingInformation.length ?? 0,
          clarificationQuestionCount: analysisAfter?.result?.clarificationQuestions.length ?? 0,
        },
        stories: {
          status: storyAfter?.status,
          modelId: storyAfter?.modelId,
          errorCode: storyAfter?.errorCode,
          count: stories.length,
          draftCount: stories.filter((item) => item.status === "draft").length,
          sample: stories[0]
            ? {
                storyId: stories[0].storyId,
                title: stories[0].title,
                status: stories[0].status,
                statement: stories[0].statement,
              }
            : null,
        },
      },
      null,
      2,
    ),
  );

  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : "failed" }));
  process.exit(1);
});
