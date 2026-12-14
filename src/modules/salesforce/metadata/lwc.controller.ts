import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../utils/api-response.js";
import type { createLwcExtractionService } from "./lwc-extraction.service.js";
import {
  lwcExtractBodySchema,
  lwcListBundlesQuerySchema,
  lwcListResourcesQuerySchema,
} from "./lwc.validation.js";

export function createLwcController(service: ReturnType<typeof createLwcExtractionService>) {
  return {
    extract: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const body = lwcExtractBodySchema.parse(req.body);
        const job = await service.startLwcExtraction(req.authUserId, body);
        sendSuccess(res, { job }, {
          message: "LWC metadata extraction job queued",
          status: 202,
        });
      } catch (error) {
        next(error);
      }
    },

    listBundles: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = lwcListBundlesQuerySchema.parse(req.query);
        const result = await service.listBundles(req.authUserId, query);
        sendSuccess(res, result, { message: "LWC bundles retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listResources: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = lwcListResourcesQuerySchema.parse(req.query);
        const result = await service.listResources(req.authUserId, query);
        sendSuccess(res, result, { message: "LWC resources retrieved" });
      } catch (error) {
        next(error);
      }
    },
  };
}