import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../utils/api-response.js";
import {
  flowChildListQuerySchema,
  flowExtractBodySchema,
  flowListQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./flow.validation.js";
import type { createFlowExtractionService } from "./flow-extraction.service.js";

export function createFlowController(
  service: ReturnType<typeof createFlowExtractionService>,
) {
  return {
    extract: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const body = flowExtractBodySchema.parse(req.body);
        const job = await service.startFlowExtraction(req.authUserId, body);
        sendSuccess(res, { job }, {
          message: "Flow metadata extraction job queued",
          status: 202,
        });
      } catch (error) {
        next(error);
      }
    },

    listFlows: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = flowListQuerySchema.parse(req.query);
        const result = await service.listFlows(req.authUserId, query);
        sendSuccess(res, result, { message: "Salesforce Flows retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getFlow: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const flowId = normalizeParam(req.params.id);
        if (!flowId) {
          throw new Error("Missing flow id");
        }
        const flow = await service.getFlow(req.authUserId, workspaceId, flowId);
        sendSuccess(res, { flow }, { message: "Salesforce Flow retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listVersions: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const flowId = normalizeParam(req.params.id);
        if (!flowId) {
          throw new Error("Missing flow id");
        }
        const pagination = flowChildListQuerySchema.parse(req.query);
        const result = await service.listFlowVersions(req.authUserId, workspaceId, flowId, {
          page: pagination.page,
          limit: pagination.limit,
        });
        sendSuccess(res, result, { message: "Flow versions retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listElements: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const flowId = normalizeParam(req.params.id);
        if (!flowId) {
          throw new Error("Missing flow id");
        }
        const query = flowChildListQuerySchema.parse(req.query);
        const result = await service.listFlowElements(
          req.authUserId,
          workspaceId,
          flowId,
          {
            page: query.page,
            limit: query.limit,
            versionId: query.versionId,
          },
        );
        sendSuccess(res, result, { message: "Flow elements retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listConnections: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const flowId = normalizeParam(req.params.id);
        if (!flowId) {
          throw new Error("Missing flow id");
        }
        const query = flowChildListQuerySchema.parse(req.query);
        const result = await service.listFlowConnections(
          req.authUserId,
          workspaceId,
          flowId,
          {
            page: query.page,
            limit: query.limit,
            versionId: query.versionId,
          },
        );
        sendSuccess(res, result, { message: "Flow connections retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getSource: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const flowId = normalizeParam(req.params.id);
        if (!flowId) {
          throw new Error("Missing flow id");
        }
        const versionId = normalizeQueryParam(req.query.versionId);
        const source = await service.getFlowSource(
          req.authUserId,
          workspaceId,
          flowId,
          versionId,
        );
        sendSuccess(res, { source }, { message: "Flow metadata source retrieved" });
      } catch (error) {
        next(error);
      }
    },
  };
}

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function normalizeQueryParam(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }
  return undefined;
}