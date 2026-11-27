import { describe, expect, it } from "vitest";
import {
  createRequireWorkspaceRole,
  hasMinimumRole,
} from "../src/middleware/auth.js";
import type { WorkspaceRole } from "../src/modules/memberships/membership.model.js";
import type { NextFunction, Request, Response } from "express";

function mockResponse(): Response {
  return {
    status: () => mockResponse(),
    json: () => mockResponse(),
  } as unknown as Response;
}

describe("workspace authorization", () => {
  it("evaluates role hierarchy", () => {
    expect(hasMinimumRole("owner", "member")).toBe(true);
    expect(hasMinimumRole("admin", "member")).toBe(true);
    expect(hasMinimumRole("member", "admin")).toBe(false);
  });

  it("allows owner access for member-required operations", () => {
    const req = {
      workspaceMembership: { workspaceId: "1", role: "owner" as WorkspaceRole },
    } as Request;
    const next = viNext();

    createRequireWorkspaceRole("member")(req, mockResponse(), next);
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
  });

  it("blocks member access for admin-required operations", () => {
    const req = {
      workspaceMembership: { workspaceId: "1", role: "member" as WorkspaceRole },
    } as Request;
    const next = viNext();

    createRequireWorkspaceRole("admin")(req, mockResponse(), next);
    const error = next.mock.calls[0]?.[0] as Error;
    expect(error).toBeTruthy();
    expect(error.message).toContain("Insufficient workspace permissions");
  });
});

function viNext(): NextFunction & { mock: { calls: unknown[][] } } {
  const calls: unknown[][] = [];
  const next = ((error?: unknown) => {
    calls.push([error]);
  }) as NextFunction & { mock: { calls: unknown[][] } };
  next.mock = { calls };
  return next;
}