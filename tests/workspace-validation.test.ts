import { describe, expect, it } from "vitest";
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
} from "../src/modules/workspaces/workspace.validation.js";

describe("workspace validation", () => {
  it("accepts valid create payloads", () => {
    expect(createWorkspaceSchema.parse({ name: "RevOps" })).toEqual({
      name: "RevOps",
    });
    expect(
      createWorkspaceSchema.parse({ name: "RevOps", description: "Primary team" }),
    ).toEqual({
      name: "RevOps",
      description: "Primary team",
    });
  });

  it("rejects short workspace names", () => {
    expect(() => createWorkspaceSchema.parse({ name: "A" })).toThrow();
  });

  it("requires at least one update field", () => {
    expect(() => updateWorkspaceSchema.parse({})).toThrow();
  });

  it("accepts partial updates", () => {
    expect(updateWorkspaceSchema.parse({ description: "Updated" })).toEqual({
      description: "Updated",
    });
  });
});