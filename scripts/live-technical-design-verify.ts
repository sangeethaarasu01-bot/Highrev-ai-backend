/**
 * Live-verifies technical design generation for an approved user story.
 * Usage: npx tsx scripts/live-technical-design-verify.ts
 */
import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { Project } from "../src/modules/projects/project.model.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { ProjectRequirementAnalysis } from "../src/modules/project-analysis/models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "../src/modules/project-analysis/models/project-story-generation.model.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { ProjectTechnicalDesign } from "../src/modules/project-analysis/models/project-technical-design.model.js";
import { ProjectTechnicalDesignJob } from "../src/modules/project-analysis/models/project-technical-design-job.model.js";
import { createTechnicalDesignProcessor } from "../src/modules/project-analysis/technical-design.processor.js";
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

  const connection = await SalesforceConnection.findOne({
    workspaceId: workspace._id,
    connectionStatus: "active",
  }).sort({ lastConnectedAt: -1 });

  const project = await Project.create({
    projectName: "Phase 3 Live Verification",
    projectPrompt:
      "Implement Salesforce CPQ subscription quoting for annual and monthly products. Do not invent a product catalog.",
    status: "active",
    workspaceId: workspace._id,
    createdBy: workspace.ownerId,
    documents: [],
  });

  const analysis = await ProjectRequirementAnalysis.create({
    workspaceId: workspace._id,
    projectId: project._id,
    createdBy: workspace.ownerId,
    status: "completed",
    sourceFingerprint: `live-td-analysis-${project._id.toString()}`,
    salesforceConnectionId: connection?._id,
    completedAt: new Date(),
    result: {
      businessRequirements: [
        {
          id: "BR-001",
          title: "Subscription quoting",
          description: "Sales must quote annual and monthly subscriptions.",
        },
      ],
      functionalRequirements: [
        {
          id: "FR-001",
          title: "Create a subscription quote",
          description: "A sales rep can create a quote from a subscription product.",
        },
      ],
      nonFunctionalRequirements: [],
      businessRules: [
        {
          id: "RULE-001",
          title: "Annual discount",
          description: "Annual subscriptions receive a 10 percent discount.",
        },
      ],
      userRoles: ["Sales Rep"],
      salesforceObjects: [],
      integrations: [],
      technicalConstraints: [],
      missingInformation: ["The product catalog has not been attached."],
      clarificationQuestions: ["Which billing frequencies are in scope besides annual and monthly?"],
      assumptions: ["Salesforce CPQ is licensed."],
    },
  });

  const generation = await ProjectStoryGeneration.create({
    workspaceId: workspace._id,
    projectId: project._id,
    analysisJobId: analysis._id,
    createdBy: workspace.ownerId,
    status: "completed",
    sourceFingerprint: `live-td-stories-${project._id.toString()}`,
    storyCount: 1,
    completedAt: new Date(),
  });

  const story = await ProjectUserStory.create({
    workspaceId: workspace._id,
    projectId: project._id,
    generationJobId: generation._id,
    analysisJobId: analysis._id,
    storyId: "US-001",
    title: "Create a subscription quote",
    description: "Allow sales reps to create a CPQ subscription quote.",
    userRole: "Sales Rep",
    statement:
      "As a Sales Rep, I want to create a subscription quote, so that I can sell recurring products.",
    acceptanceCriteria: [
      "A sales rep can start a quote from a subscription product.",
      "The quote stores the selected billing frequency.",
    ],
    priority: "High",
    relatedRequirements: ["FR-001"],
    dependencies: [],
    salesforceComponents: ["Quote"],
    assumptions: ["CPQ is available."],
    status: "approved",
    reviewedAt: new Date(),
    reviewedBy: workspace.ownerId,
  });

  const job = await ProjectTechnicalDesignJob.create({
    workspaceId: workspace._id,
    projectId: project._id,
    createdBy: workspace.ownerId,
    status: "pending",
    sourceFingerprint: `live-td-${project._id.toString()}`,
    salesforceConnectionId: undefined,
    userStoryIds: [story._id],
    forceRegenerate: false,
  });

  const processor = createTechnicalDesignProcessor({ env, logger });
  await processor.run(job._id.toString());

  const jobAfter = await ProjectTechnicalDesignJob.findById(job._id).lean();
  const design = await ProjectTechnicalDesign.findOne({
    projectId: project._id,
    userStoryId: story._id,
  }).lean();

  console.log(
    JSON.stringify(
      {
        projectId: project._id.toString(),
        storyId: story.storyId,
        storyStatus: story.status,
        aiProvider: selectedProvider,
        modelConfigured: Boolean(selectedModel),
        salesforceConnectionAvailable: Boolean(connection),
        salesforceConnectionUsed: false,
        job: {
          status: jobAfter?.status,
          modelId: jobAfter?.modelId,
          provider: jobAfter?.provider,
          designCount: jobAfter?.designCount,
          errorCode: jobAfter?.errorCode,
          errorMessage: jobAfter?.errorMessage,
        },
        design: design
          ? {
              id: design._id.toString(),
              status: design.status,
              version: design.version,
              componentCount: design.result.components.length,
              existingCount: design.result.components.filter((item) => item.existence === "existing")
                .length,
              proposedCount: design.result.components.filter((item) => item.existence === "proposed")
                .length,
              mappedCriteria: design.result.acceptanceCriteriaMappings.length,
              unmappedCriteria: design.result.acceptanceCriteriaMappings.filter(
                (item) => item.unmappedReason,
              ).length,
              sampleComponents: design.result.components.slice(0, 4).map((item) => ({
                apiName: item.apiName,
                componentType: item.componentType,
                existence: item.existence,
                reusable: item.reusable,
              })),
            }
          : null,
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
