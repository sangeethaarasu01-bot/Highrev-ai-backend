import type { Request, Response } from "express";
import { buildHealthResponse, type HealthServiceDeps } from "./health.service.js";

export function createHealthController(deps: HealthServiceDeps) {
  return (_req: Request, res: Response): void => {
    const { payload, httpStatus } = buildHealthResponse(deps);
    res.status(httpStatus).json(payload);
  };
}