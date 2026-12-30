/**
 * Live-verifies Salesforce code generation from an approved technical design.
 * Usage: npx tsx scripts/live-code-generation-verify.ts
 */
import dotenv from "dotenv";
import { Types } from "mongoose";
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
import { ProjectCodeGenerationJob } from "../src/modules/code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../src/modules/code-generation/models/project-generated-artifact.model.js";
import { createCodeGenerationProcessor } from "../src/modules/code-generation/code-generation.processor.js";
import { buildPackageXml } from "../src/modules/code-generation/package-xml.js";
import { createStoreZip } from "../src/modules/code-generation/zip-store.js";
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
    projectName: "Phase 4 Live Verification",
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
    sourceFingerprint: `live-cg-analysis-${project._id.toString()}`,
    salesforceConnectionId: connection?._id,
    completedAt: new Date(),
    result: {
      businessRequirements: [],
      functionalRequirements: [],
      nonFunctionalRequirements: [],
      businessRules: [],
      userRoles: ["Sales Rep"],
      salesforceObjects: [],
      integrations: [],
      technicalConstraints: [],
      missingInformation: [],
      clarificationQuestions: [],
      assumptions: ["Salesforce CPQ is licensed."],
    },
  });

  const generation = await ProjectStoryGeneration.create({
    workspaceId: workspace._id,
    projectId: project._id,
    analysisJobId: analysis._id,
    createdBy: workspace.ownerId,
    status: "completed",
    sourceFingerprint: `live-cg-stories-${project._id.toString()}`,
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
    acceptanceCriteria: ["A sales rep can start a quote from a subscription product."],
    priority: "High",
    relatedRequirements: ["FR-001"],
    dependencies: [],
    salesforceComponents: ["Quote"],
    assumptions: ["CPQ is available."],
    status: "approved",
    reviewedAt: new Date(),
    reviewedBy: workspace.ownerId,
  });

  const design = await ProjectTechnicalDesign.create({
    workspaceId: workspace._id,
    projectId: project._id,
    userStoryId: story._id,
    storyId: "US-001",
    jobId: new Types.ObjectId(),
    version: 1,
    status: "approved",
    sourceFingerprint: `live-cg-design-${project._id.toString()}`,
    result: {
      storyId: "US-001",
      storyTitle: "Create a subscription quote",
      storyDescription: "Allow sales reps to create a CPQ subscription quote.",
      acceptanceCriteria: ["A sales rep can start a quote from a subscription product."],
      components: [
        {
          componentType: "standard_object",
          apiName: "Quote",
          existence: "proposed",
          reusable: false,
          rationale: "Quote header",
        },
        {
          componentType: "apex_class",
          apiName: "QuoteSubscriptionService",
          existence: "proposed",
          reusable: false,
          rationale: "Create subscription quotes",
        },
        {
          componentType: "lwc",
          apiName: "quoteSubscriptionForm",
          existence: "proposed",
          reusable: false,
          rationale: "Capture quote input",
        },
        {
          componentType: "record_triggered_flow",
          apiName: "Quote_Subscription_Flow",
          existence: "proposed",
          reusable: false,
          rationale: "Automate after quote save",
        },
        {
          componentType: "new_field",
          apiName: "Billing_Frequency__c",
          parentObjectApiName: "Quote",
          existence: "proposed",
          reusable: false,
          rationale: "Store billing frequency",
        },
      ],
      reusableComponents: [],
      implementationApproach: {
        summary: "Generate Quote subscription artifacts.",
        whatNeedsToBeImplemented: "Service class, LWC, flow, and billing field.",
        componentsInvolved: ["QuoteSubscriptionService"],
        whyEachComponentIsRequired: ["Service creates quotes."],
        dependencies: ["Quote"],
        executionSequence: ["Create field", "Create Apex", "Create LWC"],
        technicalConsiderations: ["with sharing"],
        securityConsiderations: ["CRUD checks"],
        governorLimitConsiderations: ["No SOQL in loops"],
        potentialRisks: ["Catalog missing"],
      },
      acceptanceCriteriaMappings: [
        {
          criterion: "A sales rep can start a quote from a subscription product.",
          technicalImplementation: "Use QuoteSubscriptionService",
          validationApproach: "Call the service in a test.",
        },
      ],
      missingInformation: {
        missingSalesforceFields: [],
        unclearBusinessRules: [],
        missingPermissions: [],
        unclearAutomationConditions: [],
        ambiguousRequirements: [],
      },
      assumptions: [],
      inventoryCorrections: [],
    },
  });

  const job = await ProjectCodeGenerationJob.create({
    workspaceId: workspace._id,
    projectId: project._id,
    createdBy: workspace.ownerId,
    status: "pending",
    sourceFingerprint: `live-cg-${project._id.toString()}`,
    salesforceConnectionId: connection?._id,
    technicalDesignIds: [design._id],
    forceRegenerate: false,
  });

  const processor = createCodeGenerationProcessor({ env, logger });
  await processor.run(job._id.toString());

  const jobAfter = await ProjectCodeGenerationJob.findById(job._id).lean();
  const artifacts = await ProjectGeneratedArtifact.find({ projectId: project._id })
    .sort({ packagePath: 1 })
    .lean();
  const downloadable = artifacts.filter((item) => item.action !== "reuse");
  const zip = createStoreZip([
    {
      path: "manifest/package.xml",
      content: buildPackageXml(downloadable, env.SALESFORCE_API_VERSION),
    },
    ...downloadable.map((item) => ({ path: item.packagePath, content: item.content })),
  ]);

  console.log(
    JSON.stringify(
      {
        projectId: project._id.toString(),
        designId: design._id.toString(),
        designStatus: design.status,
        aiProvider: selectedProvider,
        modelConfigured: Boolean(selectedModel),
        salesforceConnectionAvailable: Boolean(connection),
        deployed: false,
        orgMetadataModified: false,
        job: {
          status: jobAfter?.status,
          modelId: jobAfter?.modelId,
          provider: jobAfter?.provider,
          artifactCount: jobAfter?.artifactCount,
          errorCode: jobAfter?.errorCode,
          errorMessage: jobAfter?.errorMessage,
        },
        artifacts: artifacts.map((item) => ({
          kind: item.kind,
          apiName: item.apiName,
          fileName: item.fileName,
          packagePath: item.packagePath,
          action: item.action,
          status: item.status,
          version: item.version,
        })),
        zip: {
          bytes: zip.length,
          signature: zip.subarray(0, 2).toString("utf8"),
          containsPackageXml: zip.toString("utf8").includes("manifest/package.xml"),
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
