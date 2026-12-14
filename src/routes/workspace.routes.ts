import { Router } from "express";
import type { Env } from "../config/env.js";
import { createWorkspaceController } from "../modules/workspaces/workspace.controller.js";
import {
  createRequireAuth,
  createRequireWorkspaceMembership,
  createRequireWorkspaceRole,
} from "../middleware/auth.js";

export function createWorkspaceRouter(env: Env): Router {
  const router = Router();
  const controller = createWorkspaceController();
  const requireAuth = createRequireAuth(env);
  const requireWorkspaceMembership = createRequireWorkspaceMembership();

  const memberAccess = [
    requireAuth,
    requireWorkspaceMembership,
    createRequireWorkspaceRole("member"),
  ];

  const adminAccess = [
    requireAuth,
    requireWorkspaceMembership,
    createRequireWorkspaceRole("admin"),
  ];

  const ownerAccess = [
    requireAuth,
    requireWorkspaceMembership,
    createRequireWorkspaceRole("owner"),
  ];

  router.get("/invitations/preview", controller.previewInvitation);
  router.post("/invitations/register", controller.registerFromInvitation);
  router.get("/invitations/mine", requireAuth, controller.listMyPendingInvitations);
  router.post(
    "/invitations/accept-pending",
    requireAuth,
    controller.acceptPendingInvitation,
  );
  router.post("/invitations/accept", requireAuth, controller.acceptInvitation);
  router.post("/invitations/decline", requireAuth, controller.declineInvitation);
  router.post("/", requireAuth, controller.create);
  router.get("/", requireAuth, controller.list);
  router.get("/:workspaceId/members", ...memberAccess, controller.listMembers);
  router.get("/:workspaceId/invitations", ...adminAccess, controller.listInvitations);
  router.post("/:workspaceId/invitations", ...adminAccess, controller.createInvitation);
  router.delete(
    "/:workspaceId/invitations/:invitationId",
    ...adminAccess,
    controller.revokeInvitation,
  );
  router.patch(
    "/:workspaceId/members/:memberUserId",
    ...adminAccess,
    controller.updateMemberRole,
  );
  router.delete(
    "/:workspaceId/members/:memberUserId",
    ...memberAccess,
    controller.removeMember,
  );
  router.post(
    "/:workspaceId/transfer-ownership",
    ...ownerAccess,
    controller.transferOwnership,
  );
  router.post(
    "/:workspaceId/invitations/:invitationId/resend",
    ...adminAccess,
    controller.resendInvitation,
  );
  router.patch("/:workspaceId", ...adminAccess, controller.update);
  router.delete("/:workspaceId", ...ownerAccess, controller.delete);
  router.get(
    "/:workspaceId",
    requireAuth,
    requireWorkspaceMembership,
    controller.getById,
  );

  return router;
}