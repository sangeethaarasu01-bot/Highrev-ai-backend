import { z } from "zod";
import {
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_PROMPT_MAX_LENGTH,
  PROJECT_STATUSES,
} from "./project.constants.js";

export const createProjectSchema = z.object({
  projectName: z
    .string({ required_error: "Project name is required" })
    .trim()
    .min(1, "Project name is required")
    .max(PROJECT_NAME_MAX_LENGTH, `Project name must be ${PROJECT_NAME_MAX_LENGTH} characters or fewer`),
  projectPrompt: z
    .string({ required_error: "Project prompt is required" })
    .trim()
    .min(1, "Project prompt is required")
    .max(
      PROJECT_PROMPT_MAX_LENGTH,
      `Project prompt must be ${PROJECT_PROMPT_MAX_LENGTH} characters or fewer`,
    ),
});

export const updateProjectSchema = z
  .object({
    projectName: z
      .string()
      .trim()
      .min(1, "Project name is required")
      .max(PROJECT_NAME_MAX_LENGTH, `Project name must be ${PROJECT_NAME_MAX_LENGTH} characters or fewer`)
      .optional(),
    projectPrompt: z
      .string()
      .trim()
      .min(1, "Project prompt is required")
      .max(
        PROJECT_PROMPT_MAX_LENGTH,
        `Project prompt must be ${PROJECT_PROMPT_MAX_LENGTH} characters or fewer`,
      )
      .optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
  })
  .refine(
    (value) =>
      value.projectName !== undefined ||
      value.projectPrompt !== undefined ||
      value.status !== undefined,
    { message: "At least one field must be provided" },
  );

export const projectWorkspaceQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
});

export const listProjectsQuerySchema = projectWorkspaceQuerySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const projectIdParamSchema = z.object({
  projectId: z.string().min(1, "projectId is required"),
});

export const projectDocumentIdParamSchema = z.object({
  projectId: z.string().min(1, "projectId is required"),
  documentId: z.string().min(1, "documentId is required"),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
