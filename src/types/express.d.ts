import type { PublicUser } from "../modules/users/user.mapper.js";
import type { WorkspaceRole } from "../modules/memberships/membership.model.js";

declare global {
  namespace Express {
    interface Request {
      authUser?: PublicUser;
      authUserId?: string;
      workspaceMembership?: {
        workspaceId: string;
        role: WorkspaceRole;
      };
    }
  }
}

export {};