import { Router } from "express";
import type { Env } from "../config/env.js";
import {
  createRequireAuth,
  createRequireWorkspaceRole,
} from "../middleware/auth.js";
import { createRequireWorkspaceQueryMembership } from "../middleware/salesforce-auth.js";
import { createProjectCreateRateLimit } from "../middleware/rate-limit.js";
import {
  createFilesystemProjectDocumentStorage,
  createMemoryProjectDocumentStorage,
  type ProjectDocumentStorage,
} from "../modules/projects/project-document-storage.js";
import { createProjectUploadMiddleware } from "../modules/projects/project-upload.middleware.js";
import { createTestSuiteController } from "../modules/test-suites/test-suite.controller.js";
import { createTestSuiteService } from "../modules/test-suites/test-suite.service.js";

export type TestSuiteRouterDeps = {
  env: Env;
  projectDocumentStorage?: ProjectDocumentStorage;
};

export function createTestSuiteRouter(deps: TestSuiteRouterDeps): Router {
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

  const service = createTestSuiteService({
    storage,
    limits: {
      maxFileBytes: deps.env.PROJECT_MAX_FILE_BYTES,
      maxDocuments: deps.env.PROJECT_MAX_DOCUMENTS,
    },
  });
  const controller = createTestSuiteController(service);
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
  router.get("/:testSuiteId", ...memberAccess, controller.getById);

  return router;
}
