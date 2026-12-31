import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import type { IncomingProjectFile } from "../projects/project-file.validation.js";
import type { createTaskService } from "./task.service.js";
import {
  createTaskSchema,
  listTasksQuerySchema,
  taskIdParamSchema,
  taskWorkspaceQuerySchema,
} from "./task.validation.js";

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function readUploadedFiles(req: Request): IncomingProjectFile[] {
  const files = Array.isArray(req.files) ? req.files : [];
  return files.map((file) => ({
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    buffer: file.buffer,
  }));
}

export function createTaskController(service: ReturnType<typeof createTaskService>) {
  return {
    create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = taskWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const payload = createTaskSchema.parse({
          title: req.body.title,
          prompt: req.body.prompt,
          salesforceConnectionId: req.body.salesforceConnectionId || undefined,
        });
        const task = await service.createTask(
          req.authUserId,
          workspaceId,
          payload,
          readUploadedFiles(req),
        );
        sendSuccess(res, { task }, {
          message: "Task created successfully",
          status: 201,
        });
      } catch (error) {
        next(error);
      }
    },

    list: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = listTasksQuerySchema.parse(req.query);
        const result = await service.listTasks(req.authUserId, query);
        sendSuccess(res, result, { message: "Tasks retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },

    getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = taskWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const { taskId } = taskIdParamSchema.parse({
          taskId: normalizeParam(req.params.taskId),
        });
        const task = await service.getTask(req.authUserId, workspaceId, taskId);
        sendSuccess(res, { task }, { message: "Task retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },

    remove: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = taskWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const { taskId } = taskIdParamSchema.parse({
          taskId: normalizeParam(req.params.taskId),
        });
        await service.deleteTask(req.authUserId, workspaceId, taskId);
        sendSuccess(res, {}, { message: "Task deleted successfully" });
      } catch (error) {
        next(error);
      }
    },
  };
}
