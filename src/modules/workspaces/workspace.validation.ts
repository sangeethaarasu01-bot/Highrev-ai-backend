import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Workspace name is required").max(120),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;