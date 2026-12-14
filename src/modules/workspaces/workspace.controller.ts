import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import {
  acceptPendingInvitationSchema,
  createInvitationSchema,
  createWorkspaceSchema,
  invitationIdParamSchema,
  invitationPreviewQuerySchema,
  invitationTokenSchema,
  registerFromInvitationSchema,
  memberUserIdParamSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  updateWorkspaceSchema,
  workspaceIdParamSchema,
} from "./workspace.validation.js";
import {
  acceptWorkspaceInvitation,
  acceptWorkspaceInvitationById,
  createWorkspaceInvitation,
  declineWorkspaceInvitation,
  getWorkspaceInvitationPreview,
  listMyPendingWorkspaceInvitations,
  listWorkspaceInvitations,
  registerAccountFromInvitation,
  resendWorkspaceInvitation,
  removeWorkspaceInvitation,
} from "./workspace-invitation.service.js";
import { getEnv } from "../../config/env.js";
import {
  removeWorkspaceMember,
  transferWorkspaceOwnership,
  updateWorkspaceMemberRole,
} from "./workspace-member.service.js";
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
        await removeWorkspaceInvitation(
          req.authUserId,
          workspaceId,
          invitationId!,
        );
        sendSuccess(res, {}, {
          message: "Invitation removed",
        });
      } catch (error) {
        next(error);
      }
    },

    previewInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = invitationPreviewQuerySchema.parse(req.query);
        const preview = await getWorkspaceInvitationPreview(query.token);
        sendSuccess(res, { preview }, {
          message: "Workspace invitation preview retrieved",
        });
      } catch (error) {
        next(error);
      }
    },

    registerFromInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = registerFromInvitationSchema.parse(req.body);
        const env = getEnv();
        const result = await registerAccountFromInvitation(
          { token: payload.token, password: payload.password },
          res,
          env,
        );
        sendSuccess(res, result, {
          message: "Account created successfully",
          status: 201,
        });
      } catch (error) {
        next(error);
      }
    },

    listMyPendingInvitations: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId || !req.authUser) {
          throw new Error("Missing auth user");
        }
        const invitations = await listMyPendingWorkspaceInvitations(
          req.authUser.email,
        );
        sendSuccess(res, { invitations }, {
          message: "Pending workspace invitations retrieved",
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

    acceptPendingInvitation: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId || !req.authUser) {
          throw new Error("Missing auth user");
        }
        const payload = acceptPendingInvitationSchema.parse(req.body);
        const result = await acceptWorkspaceInvitationById(
          req.authUserId,
          req.authUser.email,
          payload.invitationId,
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

    removeMember: async (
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
        await removeWorkspaceMember(req.authUserId, workspaceId, memberUserId!);
        sendSuccess(res, {}, { message: "Workspace member removed" });
      } catch (error) {
        next(error);
      }
    },

    transferOwnership: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = readWorkspaceId(req);
        const payload = transferOwnershipSchema.parse(req.body);
        const result = await transferWorkspaceOwnership(
          req.authUserId,
          workspaceId,
          payload.newOwnerUserId,
        );
        sendSuccess(res, result, {
          message: "Workspace ownership transferred",
        });
      } catch (error) {
        next(error);
      }
    },

    resendInvitation: async (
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
        const result = await resendWorkspaceInvitation(
          req.authUserId,
          workspaceId,
          invitationId!,
        );
        sendSuccess(res, result, { message: "Invitation resent" });
      } catch (error) {
        next(error);
      }
    },
  };
}