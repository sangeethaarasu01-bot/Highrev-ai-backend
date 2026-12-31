import { z } from "zod";
import { TASK_PROMPT_MAX_LENGTH, TASK_STATUSES, TASK_TITLE_MAX_LENGTH } from "./task.constants.js";

export const createTaskSchema = z.object({
  title: z
    .string({ required_error: "Task title is required" })
    .trim()
    .min(1, "Task title is required")
    .max(TASK_TITLE_MAX_LENGTH, `Task title must be ${TASK_TITLE_MAX_LENGTH} characters or fewer`),
  prompt: z
    .string({ required_error: "Task prompt is required" })
    .trim()
    .min(1, "Task prompt is required")
    .max(
      TASK_PROMPT_MAX_LENGTH,
      `Task prompt must be ${TASK_PROMPT_MAX_LENGTH} characters or fewer`,
    ),
  salesforceConnectionId: z.string().trim().min(1).optional(),
});

export const taskWorkspaceQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
});

export const listTasksQuerySchema = taskWorkspaceQuerySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(50),
  search: z.string().trim().max(200).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  salesforceConnectionId: z.string().trim().min(1).optional(),
});

export const taskIdParamSchema = z.object({
  taskId: z.string().min(1, "taskId is required"),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;
