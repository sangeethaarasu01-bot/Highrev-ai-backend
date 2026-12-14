import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { User } from "../src/modules/users/user.model.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { removeWorkspaceMember } from "../src/modules/workspaces/workspace-member.service.js";

describe("removeWorkspaceMember", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  it("blocks an admin from removing another admin", async () => {
    const owner = await User.create({
      fullName: "Owner",
      email: "owner@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });
    const adminA = await User.create({
      fullName: "Admin A",
      email: "admin-a@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });
    const adminB = await User.create({
      fullName: "Admin B",
      email: "admin-b@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });

    const workspace = await Workspace.create({
      name: "Test WS",
      slug: "test-ws",
      ownerId: owner._id,
      status: "active",
    });

    const now = new Date();
    await WorkspaceMembership.insertMany([
      {
        workspaceId: workspace._id,
        userId: owner._id,
        role: "owner",
        status: "active",
        joinedAt: now,
      },
      {
        workspaceId: workspace._id,
        userId: adminA._id,
        role: "admin",
        status: "active",
        joinedAt: now,
      },
      {
        workspaceId: workspace._id,
        userId: adminB._id,
        role: "admin",
        status: "active",
        joinedAt: now,
      },
    ]);

    await expect(
      removeWorkspaceMember(
        adminA._id.toString(),
        workspace._id.toString(),
        adminB._id.toString(),
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("allows an admin to remove their own membership", async () => {
    const owner = await User.create({
      fullName: "Owner",
      email: "owner2@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });
    const admin = await User.create({
      fullName: "Admin",
      email: "admin-self@highrev.test",
      passwordHash: "hash",
      isActive: true,
      emailVerified: true,
    });

    const workspace = await Workspace.create({
      name: "Self WS",
      slug: "self-ws",
      ownerId: owner._id,
      status: "active",
    });

    const now = new Date();
    await WorkspaceMembership.insertMany([
      {
        workspaceId: workspace._id,
        userId: owner._id,
        role: "owner",
        status: "active",
        joinedAt: now,
      },
      {
        workspaceId: workspace._id,
        userId: admin._id,
        role: "admin",
        status: "active",
        joinedAt: now,
      },
    ]);

    await expect(
      removeWorkspaceMember(
        admin._id.toString(),
        workspace._id.toString(),
        admin._id.toString(),
      ),
    ).resolves.toBeUndefined();

    const updated = await WorkspaceMembership.findOne({
      workspaceId: workspace._id,
      userId: admin._id,
    });
    expect(updated?.status).toBe("inactive");
  });
});