import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { createWorkspaceSchema } from "./workspace.validation.js";
import {
  createWorkspaceForUser,
  getWorkspaceForMember,
  listWorkspacesForUser,
} from "./workspace.service.js";

export function createWorkspaceController() {
  return {
    create: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const payload = createWorkspaceSchema.parse(req.body);
        const workspace = await createWorkspaceForUser(req.authUserId, payload);
        sendSuccess(res, { workspace }, {
          message: "Workspace created successfully",
          status: 201,
        });
      } catch (error) {
        next(error);
      }
    },

    list: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaces = await listWorkspacesForUser(req.authUserId);
        sendSuccess(res, { workspaces }, {
          message: "Workspaces retrieved successfully",
        });
      } catch (error) {
        next(error);
      }
    },

    getById: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const rawWorkspaceId = req.params.workspaceId;
        const workspaceId = Array.isArray(rawWorkspaceId)
          ? rawWorkspaceId[0]
          : rawWorkspaceId;
        if (!workspaceId) {
          throw new Error("Missing workspace id");
        }
        const workspace = await getWorkspaceForMember(
          req.authUserId,
          workspaceId,
        );
        sendSuccess(res, { workspace }, {
          message: "Workspace retrieved successfully",
        });
      } catch (error) {
        next(error);
      }
    },
  };
}