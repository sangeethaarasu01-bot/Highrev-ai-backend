import { Router } from "express";
import type { Logger } from "pino";
import type { Env } from "../config/env.js";
import {
  createRequireAuth,
  createRequireWorkspaceRole,
} from "../middleware/auth.js";
import { createRequireWorkspaceQueryMembership } from "../middleware/salesforce-auth.js";
import { createProjectCreateRateLimit } from "../middleware/rate-limit.js";
import { createCodeGenerationController } from "../modules/code-generation/code-generation.controller.js";
import { createCodeGenerationService } from "../modules/code-generation/code-generation.service.js";
import { createProjectAnalysisController } from "../modules/project-analysis/project-analysis.controller.js";
import { createProjectAnalysisService } from "../modules/project-analysis/project-analysis.service.js";
import type { ClaudeClient } from "../modules/organization-analysis/claude.client.js";
import { createProjectController } from "../modules/projects/project.controller.js";
import {
  createFilesystemProjectDocumentStorage,
  createMemoryProjectDocumentStorage,
  type ProjectDocumentStorage,
} from "../modules/projects/project-document-storage.js";
import { createProjectService } from "../modules/projects/project.service.js";
import { createProjectUploadMiddleware } from "../modules/projects/project-upload.middleware.js";
import { createDeploymentController } from "../modules/deployment/deployment.controller.js";
import { createDeploymentService } from "../modules/deployment/deployment.service.js";
import type { SalesforceDeployClientFactory } from "../modules/deployment/salesforce-deploy.client.js";
import {
  createSalesforceOAuthClient,
  type SalesforceOAuthClient,
} from "../modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../modules/salesforce/salesforce.service.js";
import { createStoryWorkspaceController } from "../modules/story-workspace/story-workspace.controller.js";
import { createStoryWorkspaceService } from "../modules/story-workspace/story-workspace.service.js";

export type ProjectRouterDeps = {
  env: Env;
  logger?: Logger;
  projectDocumentStorage?: ProjectDocumentStorage;
  claudeClientFactory?: (input: { apiKey: string; model: string }) => ClaudeClient;
  oauthClient?: SalesforceOAuthClient;
  deployClientFactory?: SalesforceDeployClientFactory;
};

export function createProjectRouter(deps: ProjectRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.env);
  const requireWorkspaceQuery = createRequireWorkspaceQueryMembership();
  const memberAccess = [
    requireAuth,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
  ];

  const storage =
    deps.projectDocumentStorage ??
    (deps.env.NODE_ENV === "test"
      ? createMemoryProjectDocumentStorage()
      : createFilesystemProjectDocumentStorage(deps.env.PROJECT_DOCUMENT_STORAGE_DIR));

  const service = createProjectService({
    storage,
    limits: {
      maxFileBytes: deps.env.PROJECT_MAX_FILE_BYTES,
      maxDocuments: deps.env.PROJECT_MAX_DOCUMENTS,
    },
  });
  const controller = createProjectController(service);
  const analysisService = createProjectAnalysisService({
    env: deps.env,
    logger: deps.logger,
    storage,
    createClaude: deps.claudeClientFactory,
  });
  const analysisController = createProjectAnalysisController(analysisService);
  const codeGenerationService = createCodeGenerationService({
    env: deps.env,
    logger: deps.logger,
    createClaude: deps.claudeClientFactory,
  });
  const codeGenerationController = createCodeGenerationController(codeGenerationService);
  const workspaceService = createStoryWorkspaceService({
    env: deps.env,
    logger: deps.logger,
    createClaude: deps.claudeClientFactory,
  });
  const workspace = createStoryWorkspaceController(workspaceService);
  const deployment = createDeploymentController(
    createDeploymentService({
      env: deps.env,
      logger: deps.logger,
      salesforce: createSalesforceService({
        env: deps.env,
        logger: deps.logger,
        oauthClient: deps.oauthClient ?? createSalesforceOAuthClient(deps.env),
      }),
      createClient: deps.deployClientFactory,
      isCodeBusy: workspaceService.isCodeBusy,
    }),
  );
  const uploadDocuments = createProjectUploadMiddleware(deps.env);

  router.post(
    "/",
    requireAuth,
    createProjectCreateRateLimit(deps.env),
    uploadDocuments,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    controller.create,
  );
  router.get("/", ...memberAccess, controller.list);
  router.post(
    "/:projectId/documents/process",
    ...memberAccess,
    analysisController.startDocumentProcessing,
  );
  router.get(
    "/:projectId/documents/process",
    ...memberAccess,
    analysisController.getDocumentProcessing,
  );
  router.post(
    "/:projectId/requirement-analysis",
    ...memberAccess,
    analysisController.startRequirementAnalysis,
  );
  router.get(
    "/:projectId/requirement-analysis",
    ...memberAccess,
    analysisController.getRequirementAnalysis,
  );
  router.post(
    "/:projectId/user-stories/generate",
    ...memberAccess,
    analysisController.generateUserStories,
  );
  router.get(
    "/:projectId/user-stories/generate",
    ...memberAccess,
    analysisController.getStoryGeneration,
  );
  router.get(
    "/:projectId/user-stories",
    ...memberAccess,
    analysisController.listUserStories,
  );
  router.post(
    "/:projectId/user-stories",
    ...memberAccess,
    analysisController.createUserStory,
  );
  router.delete(
    "/:projectId/user-stories/:storyId",
    ...memberAccess,
    analysisController.deleteUserStory,
  );
  router.get(
    "/:projectId/user-stories/:storyId",
    ...memberAccess,
    analysisController.getUserStory,
  );
  router.patch(
    "/:projectId/user-stories/:storyId",
    ...memberAccess,
    analysisController.updateUserStory,
  );
  router.post(
    "/:projectId/user-stories/:storyId/approve",
    ...memberAccess,
    analysisController.approveUserStory,
  );
  router.post(
    "/:projectId/user-stories/:storyId/reject",
    ...memberAccess,
    analysisController.rejectUserStory,
  );
  const storyPath = "/:projectId/user-stories/:storyId";
  router.post(`${storyPath}/completion`, ...memberAccess, workspace.setCompleted);
  router.get(`${storyPath}/workspace`, ...memberAccess, workspace.get);
  router.post(`${storyPath}/workspace/records/generate`, ...memberAccess, workspace.generateRecords);
  router.patch(`${storyPath}/workspace/records`, ...memberAccess, workspace.saveRecords);
  router.post(`${storyPath}/workspace/tests/generate`, ...memberAccess, workspace.generateTests);
  router.post(`${storyPath}/workspace/tests/run`, ...memberAccess, workspace.runTests);
  router.delete(`${storyPath}/workspace/tests/:scenarioId`, ...memberAccess, workspace.deleteTest);
  router.post(`${storyPath}/workspace/document/generate`, ...memberAccess, workspace.generateDocument);
  router.get(`${storyPath}/deployment`, ...memberAccess, deployment.get);
  router.post(`${storyPath}/deployment`, ...memberAccess, deployment.start);
  router.patch(`${storyPath}/deployment/files/:artifactId`, ...memberAccess, deployment.setIncluded);
  router.post(`${storyPath}/workspace/chat`, ...memberAccess, workspace.sendMessage);
  router.delete(`${storyPath}/workspace/chat/:section`, ...memberAccess, workspace.clearChat);
  router.post(
    "/:projectId/technical-designs/:designId/reopen",
    ...memberAccess,
    analysisController.reopenTechnicalDesign,
  );
  router.post(
    "/:projectId/technical-designs/generate",
    ...memberAccess,
    analysisController.startTechnicalDesign,
  );
  router.get(
    "/:projectId/technical-designs/generate",
    ...memberAccess,
    analysisController.getTechnicalDesignGeneration,
  );
  router.get(
    "/:projectId/technical-designs",
    ...memberAccess,
    analysisController.listTechnicalDesigns,
  );
  router.get(
    "/:projectId/user-stories/:storyId/technical-design",
    ...memberAccess,
    analysisController.getTechnicalDesignByStory,
  );
  router.get(
    "/:projectId/technical-designs/:designId",
    ...memberAccess,
    analysisController.getTechnicalDesign,
  );
  router.patch(
    "/:projectId/technical-designs/:designId",
    ...memberAccess,
    analysisController.updateTechnicalDesign,
  );
  router.post(
    "/:projectId/technical-designs/:designId/regenerate",
    ...memberAccess,
    analysisController.regenerateTechnicalDesign,
  );
  router.post(
    "/:projectId/technical-designs/:designId/approve",
    ...memberAccess,
    analysisController.approveTechnicalDesign,
  );
  router.post(
    "/:projectId/technical-designs/:designId/reject",
    ...memberAccess,
    analysisController.rejectTechnicalDesign,
  );
  router.post(
    "/:projectId/code-generation/generate",
    ...memberAccess,
    codeGenerationController.start,
  );
  router.get(
    "/:projectId/code-generation/generate",
    ...memberAccess,
    codeGenerationController.getJob,
  );
  router.post(
    "/:projectId/code-generation/regenerate",
    ...memberAccess,
    codeGenerationController.regenerate,
  );
  router.get(
    "/:projectId/code-generation/download",
    ...memberAccess,
    codeGenerationController.downloadZip,
  );
  router.get(
    "/:projectId/code-generation/artifacts",
    ...memberAccess,
    codeGenerationController.listArtifacts,
  );
  router.get(
    "/:projectId/code-generation/artifacts/:artifactId",
    ...memberAccess,
    codeGenerationController.getArtifact,
  );
  router.patch(
    "/:projectId/code-generation/artifacts/:artifactId",
    ...memberAccess,
    codeGenerationController.updateArtifact,
  );
  router.post(
    "/:projectId/code-generation/artifacts/:artifactId/approve",
    ...memberAccess,
    codeGenerationController.approveArtifact,
  );
  router.post(
    "/:projectId/code-generation/artifacts/:artifactId/reject",
    ...memberAccess,
    codeGenerationController.rejectArtifact,
  );
  router.post(
    "/:projectId/documents",
    requireAuth,
    uploadDocuments,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    controller.addDocuments,
  );
  router.delete(
    "/:projectId/documents/:documentId",
    ...memberAccess,
    controller.removeDocument,
  );
  router.get(
    "/:projectId/documents/:documentId",
    ...memberAccess,
    controller.downloadDocument,
  );
  router.get("/:projectId", ...memberAccess, controller.getById);
  router.patch("/:projectId", ...memberAccess, controller.update);
  router.delete("/:projectId", ...memberAccess, controller.remove);

  return router;
}
