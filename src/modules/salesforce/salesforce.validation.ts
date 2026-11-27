import { z } from "zod";

export const salesforceEnvironmentSchema = z.enum(["production", "sandbox"]);

export const salesforceConnectQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
  environment: salesforceEnvironmentSchema.default("production"),
});

export const salesforceWorkspaceQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
});

export const salesforceCallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});