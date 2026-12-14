import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import type { createOrganizationAnalysisService } from "./organization-analysis.service.js";
import {
  organizationAnalysisFindingsQuerySchema,
  organizationAnalysisListQuerySchema,
  organizationAnalysisWorkspaceQuerySchema,
  startOrganizationAnalysisBodySchema,
} from "./organization-analysis.validation.js";

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function createOrganizationAnalysisController(
  service: ReturnType<typeof createOrganizationAnalysisService>,
) {
  return {
    start: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const body = startOrganizationAnalysisBodySchema.parse(req.body);
        const job = await service.startAnalysis(req.authUserId, body);
        sendSuccess(res, { job }, {
          message: "Organization analysis job queued",
          status: 202,
        });
      } catch (error) {
        next(error);
      }
    },

    listJobs: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = organizationAnalysisListQuerySchema.parse(req.query);
        const result = await service.listJobs(req.authUserId, query);
        sendSuccess(res, result, { message: "Organization analysis jobs retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getJob: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = organizationAnalysisWorkspaceQuerySchema.parse(req.query).workspaceId;
        const jobId = normalizeParam(req.params.jobId);
        if (!jobId) {
          throw new Error("Missing job id");
        }
        const job = await service.getJob(req.authUserId, workspaceId, jobId);
        sendSuccess(res, { job }, { message: "Organization analysis job retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listFindings: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const jobId = normalizeParam(req.params.jobId);
        if (!jobId) {
          throw new Error("Missing job id");
        }
        const query = organizationAnalysisFindingsQuerySchema.parse(req.query);
        const result = await service.listFindings(req.authUserId, jobId, query);
        sendSuccess(res, result, { message: "Organization analysis findings retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getFinding: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = organizationAnalysisWorkspaceQuerySchema.parse(req.query).workspaceId;
        const findingId = normalizeParam(req.params.findingId);
        if (!findingId) {
          throw new Error("Missing finding id");
        }
        const finding = await service.getFinding(req.authUserId, workspaceId, findingId);
        sendSuccess(res, { finding }, { message: "Organization analysis finding retrieved" });
      } catch (error) {
        next(error);
      }
    },
  };
}