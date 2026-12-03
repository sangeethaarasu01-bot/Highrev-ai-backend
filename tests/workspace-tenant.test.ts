import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../src/middleware/error-handler.js";
import {
  assertActiveWorkspaceMembership,
  assertWorkspaceRole,
} from "../src/database/tenant/tenant-access.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { User } from "../src/modules/users/user.model.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";

describe("workspace tenant access", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  async function seedWorkspace(role: "owner" | "admin" | "member") {
    const user = await User.create({
      fullName: "Tenant User",
      email: "tenant@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });
    const workspace = await Workspace.create({
      name: "Tenant WS",
      slug: "tenant-ws",
      ownerId: user._id,
      status: "active",
    });
    await WorkspaceMembership.create({
      workspaceId: workspace._id,
      userId: user._id,
      role,
      status: "active",
      joinedAt: new Date(),
    });
    return { user, workspace };
  }

  it("rejects invalid workspace ids", async () => {
    const { user } = await seedWorkspace("owner");
    await expect(
      assertActiveWorkspaceMembership(user._id.toString(), "not-an-id"),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("allows owners for admin role checks", async () => {
    const { user, workspace } = await seedWorkspace("owner");
  const membership = await assertWorkspaceRole(
    user._id.toString(),
    workspace._id.toString(),
    ["owner", "admin"],
  );
  expect(membership.role).toBe("owner");
  });

  it("blocks members from admin-only operations", async () => {
    const { user, workspace } = await seedWorkspace("member");
    await expect(
      assertWorkspaceRole(user._id.toString(), workspace._id.toString(), [
        "owner",
        "admin",
      ]),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("blocks outsiders without membership", async () => {
    const { workspace } = await seedWorkspace("owner");
    const outsider = await User.create({
      fullName: "Outsider",
      email: "outsider@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });
    await expect(
      assertActiveWorkspaceMembership(outsider._id.toString(), workspace._id.toString()),
    ).rejects.toBeInstanceOf(AppError);
  });
});