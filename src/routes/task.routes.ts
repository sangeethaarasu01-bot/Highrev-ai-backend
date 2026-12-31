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
import { createTaskController } from "../modules/tasks/task.controller.js";
import { createTaskService } from "../modules/tasks/task.service.js";

export type TaskRouterDeps = {
  env: Env;
  projectDocumentStorage?: ProjectDocumentStorage;
};

export function createTaskRouter(deps: TaskRouterDeps): Router {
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

  const service = createTaskService({
    storage,
    limits: {
      maxFileBytes: deps.env.PROJECT_MAX_FILE_BYTES,
      maxDocuments: deps.env.PROJECT_MAX_DOCUMENTS,
    },
  });
  const controller = createTaskController(service);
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
  router.get("/:taskId", ...memberAccess, controller.getById);
  router.delete("/:taskId", ...memberAccess, controller.remove);

  return router;
}
