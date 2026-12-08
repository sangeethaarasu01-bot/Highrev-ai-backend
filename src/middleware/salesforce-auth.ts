import type { NextFunction, Request, Response } from "express";
import { WorkspaceMembership } from "../modules/memberships/membership.model.js";
import { AppError } from "./error-handler.js";

function readWorkspaceId(req: Request): string | undefined {
  const value = req.query.workspaceId;
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }
  const body = req.body as { workspaceId?: unknown } | undefined;
  if (typeof body?.workspaceId === "string") {
    return body.workspaceId;
  }
  return undefined;
}

export function createRequireWorkspaceQueryMembership() {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const workspaceId = readWorkspaceId(req);
    const userId = req.authUserId;

    if (!workspaceId || !userId) {
      next(new AppError("workspaceId is required", 400));
      return;
    }

    const membership = await WorkspaceMembership.findOne({
      workspaceId,
      userId,
      status: "active",
    });

    if (!membership) {
      next(new AppError("You do not have access to this workspace", 403));
      return;
    }

    req.workspaceMembership = {
      workspaceId,
      role: membership.role,
    };
    next();
  };
}
