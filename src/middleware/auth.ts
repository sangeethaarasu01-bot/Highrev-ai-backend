import type { NextFunction, Request, Response } from "express";
import type { Env } from "../config/env.js";
import { AppError } from "./error-handler.js";
import { findUserIdBySessionToken } from "../modules/auth/session.service.js";
import { User } from "../modules/users/user.model.js";
import { toPublicUser } from "../modules/users/user.mapper.js";
import {
  WorkspaceMembership,
  type WorkspaceRole,
} from "../modules/memberships/membership.model.js";

function normalizeRouteParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

const ROLE_RANK: Record<WorkspaceRole, number> = {
  owner: 3,
  admin: 2,
  member: 1,
};

function hasMinimumRole(
  actualRole: WorkspaceRole,
  requiredRole: WorkspaceRole,
): boolean {
  return ROLE_RANK[actualRole] >= ROLE_RANK[requiredRole];
}

export function createRequireAuth(env: Env) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const token = req.cookies?.[env.SESSION_COOKIE_NAME] as string | undefined;
    if (!token) {
      next(new AppError("Unauthorized", 401));
      return;
    }

    const userId = await findUserIdBySessionToken(token);
    if (!userId) {
      next(new AppError("Unauthorized", 401));
      return;
    }

    const user = await User.findById(userId);
    if (!user || !user.isActive) {
      next(new AppError("Unauthorized", 401));
      return;
    }

    req.authUserId = userId;
    req.authUser = toPublicUser(user);
    next();
  };
}

export function createRequireWorkspaceMembership() {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const workspaceId = normalizeRouteParam(req.params.workspaceId);
    const userId = req.authUserId;

    if (!workspaceId || !userId) {
      next(new AppError("Unauthorized", 401));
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

export function createRequireWorkspaceRole(requiredRole: WorkspaceRole) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const role = req.workspaceMembership?.role;
    if (!role || !hasMinimumRole(role, requiredRole)) {
      next(new AppError("Insufficient workspace permissions", 403));
      return;
    }
    next();
  };
}

export { hasMinimumRole, ROLE_RANK };