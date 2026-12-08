import { z } from "zod";
import { normalizeSalesforceInstanceUrl } from "./salesforce-instance-url.js";

export const salesforceEnvironmentSchema = z.enum(["production", "sandbox"]);

const salesforceInstanceUrlSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value) => normalizeSalesforceInstanceUrl(value))
  .pipe(z.string().url());

export const salesforceConnectQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
  environment: salesforceEnvironmentSchema.default("production"),
});

export const salesforceConnectBodySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
  environment: salesforceEnvironmentSchema.default("sandbox"),
  connectionName: z
    .string()
    .trim()
    .min(2, "connectionName must be at least 2 characters")
    .max(120),
  instanceUrl: salesforceInstanceUrlSchema,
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