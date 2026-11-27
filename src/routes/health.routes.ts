import { Router } from "express";
import { createHealthController } from "../modules/health/health.controller.js";
import type { HealthServiceDeps } from "../modules/health/health.service.js";

export function createHealthRouter(deps: HealthServiceDeps): Router {
  const router = Router();
  router.get("/health", createHealthController(deps));
  return router;
}