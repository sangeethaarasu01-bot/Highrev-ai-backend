import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../utils/api-response.js";
import { SECURITY_METADATA_DISCLAIMER } from "./security.mapper.js";
import {
  securityExtractBodySchema,
  securityGrantedPermissionsQuerySchema,
  securityListGroupsQuerySchema,
  securityListPermissionSetsQuerySchema,
  securityListProfilesQuerySchema,
} from "./security.validation.js";
import type { createSecurityExtractionService } from "./security-extraction.service.js";

export function createSecurityController(
  service: ReturnType<typeof createSecurityExtractionService>,
) {
  return {
    extract: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const body = securityExtractBodySchema.parse(req.body);
        const job = await service.startSecurityExtraction(req.authUserId, body);
        sendSuccess(
          res,
          { job, disclaimer: SECURITY_METADATA_DISCLAIMER },
          {
            message: "Security metadata extraction job queued",
            status: 202,
          },
        );
      } catch (error) {
        next(error);
      }
    },

    listProfiles: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityListProfilesQuerySchema.parse(req.query);
        const result = await service.listProfiles(req.authUserId, query);
        sendSuccess(res, result, { message: "Profiles retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listPermissionSets: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityListPermissionSetsQuerySchema.parse(req.query);
        const result = await service.listPermissionSets(req.authUserId, query);
        sendSuccess(res, result, { message: "Permission sets retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listPermissionSetGroups: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityListGroupsQuerySchema.parse(req.query);
        const result = await service.listPermissionSetGroups(req.authUserId, query);
        sendSuccess(res, result, { message: "Permission set groups retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listObjectPermissions: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityGrantedPermissionsQuerySchema.parse(req.query);
        const result = await service.listObjectPermissions(req.authUserId, query);
        sendSuccess(res, result, { message: "Object permissions retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listFieldPermissions: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityGrantedPermissionsQuerySchema.parse(req.query);
        const result = await service.listFieldPermissions(req.authUserId, query);
        sendSuccess(res, result, { message: "Field permissions retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listSystemPermissions: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityGrantedPermissionsQuerySchema.parse(req.query);
        const result = await service.listSystemPermissions(req.authUserId, query);
        sendSuccess(res, result, { message: "System permissions retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listComponentAccess: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = securityGrantedPermissionsQuerySchema.parse(req.query);
        const result = await service.listComponentAccess(req.authUserId, query);
        sendSuccess(res, result, { message: "Component access retrieved" });
      } catch (error) {
        next(error);
      }
    },
  };
}