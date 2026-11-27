import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../utils/api-response.js";
import {
  apexExtractBodySchema,
  apexListClassesQuerySchema,
  apexListTriggersQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./apex.validation.js";
import type { createApexExtractionService } from "./apex-extraction.service.js";

export function createApexController(
  service: ReturnType<typeof createApexExtractionService>,
) {
  return {
    extract: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const body = apexExtractBodySchema.parse(req.body);
        const job = await service.startApexExtraction(req.authUserId, body);
        sendSuccess(res, { job }, {
          message: "Apex metadata extraction job queued",
          status: 202,
        });
      } catch (error) {
        next(error);
      }
    },

    listClasses: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = apexListClassesQuerySchema.parse(req.query);
        const result = await service.listClasses(req.authUserId, query);
        sendSuccess(res, result, { message: "Apex classes retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getClass: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const classId = normalizeParam(req.params.id);
        if (!classId) {
          throw new Error("Missing class id");
        }
        const apexClass = await service.getClass(req.authUserId, workspaceId, classId);
        sendSuccess(res, { class: apexClass }, { message: "Apex class retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getClassSource: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const classId = normalizeParam(req.params.id);
        if (!classId) {
          throw new Error("Missing class id");
        }
        const source = await service.getClassSource(
          req.authUserId,
          workspaceId,
          classId,
        );
        sendSuccess(res, { source }, { message: "Apex class source retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listTriggers: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = apexListTriggersQuerySchema.parse(req.query);
        const result = await service.listTriggers(req.authUserId, query);
        sendSuccess(res, result, { message: "Apex triggers retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getTrigger: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const triggerId = normalizeParam(req.params.id);
        if (!triggerId) {
          throw new Error("Missing trigger id");
        }
        const trigger = await service.getTrigger(
          req.authUserId,
          workspaceId,
          triggerId,
        );
        sendSuccess(res, { trigger }, { message: "Apex trigger retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getTriggerSource: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const triggerId = normalizeParam(req.params.id);
        if (!triggerId) {
          throw new Error("Missing trigger id");
        }
        const source = await service.getTriggerSource(
          req.authUserId,
          workspaceId,
          triggerId,
        );
        sendSuccess(res, { source }, { message: "Apex trigger source retrieved" });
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