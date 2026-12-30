import { z } from "zod";

export const codeGenerationQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
  designId: z.string().min(1).optional(),
});

export const startCodeGenerationSchema = z.object({
  salesforceConnectionId: z.string().min(1).optional(),
  designIds: z.array(z.string().min(1)).max(40).optional(),
});

export const updateGeneratedArtifactSchema = z
  .object({
    content: z.string().min(1).max(500_000).optional(),
    notes: z.string().trim().max(4000).optional(),
  })
  .refine((value) => value.content !== undefined || value.notes !== undefined, {
    message: "At least one field must be provided",
  });

export const rejectGeneratedArtifactSchema = z.object({
  reviewNote: z.string().trim().max(4000).optional(),
});

export type StartCodeGenerationInput = z.infer<typeof startCodeGenerationSchema>;
export type UpdateGeneratedArtifactInput = z.infer<typeof updateGeneratedArtifactSchema>;
