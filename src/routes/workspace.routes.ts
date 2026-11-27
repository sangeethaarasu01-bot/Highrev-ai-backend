import { Router } from "express";
import type { Env } from "../config/env.js";
import { createWorkspaceController } from "../modules/workspaces/workspace.controller.js";
import {
  createRequireAuth,
  createRequireWorkspaceMembership,
} from "../middleware/auth.js";

export function createWorkspaceRouter(env: Env): Router {
  const router = Router();
  const controller = createWorkspaceController();
  const requireAuth = createRequireAuth(env);
  const requireWorkspaceMembership = createRequireWorkspaceMembership();

  router.post("/", requireAuth, controller.create);
  router.get("/", requireAuth, controller.list);
  router.get(
    "/:workspaceId",
    requireAuth,
    requireWorkspaceMembership,
    controller.getById,
  );

  return router;
}