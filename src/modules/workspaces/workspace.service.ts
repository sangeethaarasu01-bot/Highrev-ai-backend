import type { ClientSession } from "mongoose";
import { AppError } from "../../middleware/error-handler.js";
import { runInTransaction } from "../../database/transactions.js";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { buildSlugCandidate, slugifyName } from "../../utils/slug.js";
import { WorkspaceMembership } from "../memberships/membership.model.js";
import { Workspace, type WorkspaceDocument } from "./workspace.model.js";
import type { CreateWorkspaceInput } from "./workspace.validation.js";

export type PublicWorkspace = {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

function toPublicWorkspace(workspace: WorkspaceDocument): PublicWorkspace {
  return {
    id: workspace._id.toString(),
    name: workspace.name,
    slug: workspace.slug,
    ownerId: workspace.ownerId.toString(),
    status: workspace.status,
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
  };
}

async function allocateUniqueSlug(
  baseName: string,
  session?: ClientSession,
): Promise<string> {
  const baseSlug = slugifyName(baseName);

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = buildSlugCandidate(baseSlug, attempt);
    const query = Workspace.exists({ slug: candidate });
    const exists = session ? await query.session(session) : await query;
    if (!exists) {
      return candidate;
    }
  }

  throw new AppError("Unable to generate a unique workspace slug", 500);
}

export async function createWorkspaceForUser(
  userId: string,
  input: CreateWorkspaceInput,
): Promise<PublicWorkspace> {
  try {
    return await runInTransaction(async (session) => {
      const slug = await allocateUniqueSlug(input.name, session);

      const [workspace] = await Workspace.create(
        [
          {
            name: input.name.trim(),
            slug,
            ownerId: userId,
            status: "active",
          },
        ],
        { session },
      );

      if (!workspace) {
        throw new AppError("Unable to create workspace", 500);
      }

      await WorkspaceMembership.create(
        [
          {
            workspaceId: workspace._id,
            userId,
            role: "owner",
            status: "active",
            joinedAt: new Date(),
          },
        ],
        { session },
      );

      return toPublicWorkspace(workspace);
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw new AppError("Unable to create workspace due to a conflict", 409);
    }
    throw error;
  }
}

export async function listWorkspacesForUser(
  userId: string,
): Promise<PublicWorkspace[]> {
  const memberships = await WorkspaceMembership.find({
    userId,
    status: "active",
  })
    .select("workspaceId")
    .lean();

  const workspaceIds = memberships.map((item) => item.workspaceId);

  const workspaces = await Workspace.find({
    _id: { $in: workspaceIds },
    status: "active",
  })
    .sort({ createdAt: -1 })
    .exec();

  return workspaces.map(toPublicWorkspace);
}

export async function getWorkspaceForMember(
  userId: string,
  workspaceId: string,
): Promise<PublicWorkspace> {
  await assertActiveWorkspaceMembership(userId, workspaceId);

  const workspace = await Workspace.findOne({
    _id: workspaceId,
    status: "active",
  });

  if (!workspace) {
    throw new AppError("Workspace not found", 404);
  }

  return toPublicWorkspace(workspace);
}