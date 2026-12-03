import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import {
  createInvitationSchema,
  createWorkspaceSchema,
  invitationIdParamSchema,
  invitationTokenSchema,
  memberUserIdParamSchema,
  updateMemberRoleSchema,
  updateWorkspaceSchema,
  workspaceIdParamSchema,
} from "./workspace.validation.js";
import {
  acceptWorkspaceInvitation,
  createWorkspaceInvitation,
  declineWorkspaceInvitation,
  listWorkspaceInvitations,
  revokeWorkspaceInvitation,
} from "./workspace-invitation.service.js";
import { updateWorkspaceMemberRole } from "./workspace-member.service.js";
import {
  createWorkspaceForUser,
  getWorkspaceForMember,
  listWorkspaceMembersForUser,
  listWorkspacesForUser,
  suspendWorkspaceForOwner,
  updateWorkspaceForMember,
} from "./workspace.service.js";

function readWorkspaceId(req: Request): string {
  const rawWorkspaceId = req.params.workspaceId;
  const workspaceId = Array.isArray(rawWorkspaceId)
    ? rawWorkspaceId[0]
    : rawWorkspaceId;
  const parsed = workspaceIdParamSchema.parse({ workspaceId });
  return parsed.workspaceId;
}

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
        const workspaceId = readWorkspaceId(req);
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

    update: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const payload = updateWorkspaceSchema.parse(req.body);
        const workspace = await updateWorkspaceForMember(
          req.authUserId,
          workspaceId,
          payload,
        );
        sendSuccess(res, { workspace }, {
          message: "Workspace updated successfully",
        });
      } catch (error) {
        next(error);
      }
    },

    delete: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        await suspendWorkspaceForOwner(req.authUserId, workspaceId);
        sendSuccess(res, {}, {
          message: "Workspace deleted successfully",
        });
      } catch (error) {
        next(error);
      }
    },

    listMembers: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const members = await listWorkspaceMembersForUser(
          req.authUserId,
          workspaceId,
        );
        sendSuccess(res, { members }, {
          message: "Workspace members retrieved successfully",
        });
      } catch (error) {
        next(error);
      }
    },

    createInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const payload = createInvitationSchema.parse(req.body);
        const result = await createWorkspaceInvitation(
          req.authUserId,
          workspaceId,
          payload,
        );
        sendSuccess(res, result, {
          message: "Workspace invitation created",
          status: 201,
        });
      } catch (error) {
        next(error);
      }
    },

    listInvitations: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const invitations = await listWorkspaceInvitations(
          req.authUserId,
          workspaceId,
        );
        sendSuccess(res, { invitations }, {
          message: "Workspace invitations retrieved successfully",
        });
      } catch (error) {
        next(error);
      }
    },

    revokeInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const rawInvitationId = req.params.invitationId;
        const invitationId = Array.isArray(rawInvitationId)
          ? rawInvitationId[0]
          : rawInvitationId;
        invitationIdParamSchema.parse({ invitationId });
        const invitation = await revokeWorkspaceInvitation(
          req.authUserId,
          workspaceId,
          invitationId!,
        );
        sendSuccess(res, { invitation }, {
          message: "Workspace invitation revoked",
        });
      } catch (error) {
        next(error);
      }
    },

    acceptInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId || !req.authUser) {
          throw new Error("Missing auth user");
        }
        const payload = invitationTokenSchema.parse(req.body);
        const result = await acceptWorkspaceInvitation(
          req.authUserId,
          req.authUser.email,
          payload.token,
        );
        sendSuccess(res, result, {
          message: "Workspace invitation accepted",
        });
      } catch (error) {
        next(error);
      }
    },

    declineInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId || !req.authUser) {
          throw new Error("Missing auth user");
        }
        const payload = invitationTokenSchema.parse(req.body);
        await declineWorkspaceInvitation(
          req.authUserId,
          req.authUser.email,
          payload.token,
        );
        sendSuccess(res, {}, {
          message: "Workspace invitation declined",
        });
      } catch (error) {
        next(error);
      }
    },

    updateMemberRole: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const rawMemberUserId = req.params.memberUserId;
        const memberUserId = Array.isArray(rawMemberUserId)
          ? rawMemberUserId[0]
          : rawMemberUserId;
        memberUserIdParamSchema.parse({ memberUserId });
        const payload = updateMemberRoleSchema.parse(req.body);
        const member = await updateWorkspaceMemberRole(
          req.authUserId,
          workspaceId,
          memberUserId!,
          payload.role,
        );
        sendSuccess(res, { member }, {
          message: "Workspace member role updated",
        });
      } catch (error) {
        next(error);
      }
    },
  };
}