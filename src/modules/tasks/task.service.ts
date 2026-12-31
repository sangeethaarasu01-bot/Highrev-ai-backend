import mongoose, { type FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import {
  cleanupStoredDocuments,
  type ProjectDocumentStorage,
} from "../projects/project-document-storage.js";
import {
  type IncomingProjectFile,
  validateProjectFiles,
} from "../projects/project-file.validation.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { User } from "../users/user.model.js";
import { toPublicTask, type PublicTask } from "./task.mapper.js";
import { Task, type TaskDocument } from "./task.model.js";
import type { CreateTaskInput, ListTasksQuery } from "./task.validation.js";

export type TaskServiceLimits = {
  maxFileBytes: number;
  maxDocuments: number;
};

export type TaskServiceDeps = {
  storage: ProjectDocumentStorage;
  limits: TaskServiceLimits;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loadTaskForWorkspace(
  workspaceId: string,
  taskId: string,
): Promise<TaskDocument> {
  if (!mongoose.isValidObjectId(taskId)) {
    throw new AppError("Task not found", 404);
  }

  const task = await Task.findOne({ _id: taskId, workspaceId })
    .populate("createdBy", "fullName")
    .populate("updatedBy", "fullName");
  if (!task) {
    throw new AppError("Task not found", 404);
  }
  return task;
}

async function resolveSalesforceConnection(
  workspaceId: string,
  salesforceConnectionId: string | undefined,
): Promise<{ salesforceConnectionId?: string; organizationName?: string }> {
  if (!salesforceConnectionId) {
    return {};
  }
  if (!mongoose.isValidObjectId(salesforceConnectionId)) {
    throw new AppError("Salesforce connection not found", 404);
  }

  const connection = await SalesforceConnection.findOne({
    _id: salesforceConnectionId,
    workspaceId,
  }).select("organizationName");
  if (!connection) {
    throw new AppError("Salesforce connection not found", 404);
  }

  return {
    salesforceConnectionId,
    organizationName: connection.organizationName,
  };
}

export function createTaskService(deps: TaskServiceDeps) {
  async function createTask(
    userId: string,
    workspaceId: string,
    input: CreateTaskInput,
    files: IncomingProjectFile[],
  ): Promise<PublicTask> {
    await assertActiveWorkspaceMembership(userId, workspaceId);

    const creator = await User.findById(userId).select("fullName");
    if (!creator) {
      throw new AppError("User not found", 404);
    }

    const org = await resolveSalesforceConnection(workspaceId, input.salesforceConnectionId);
    const validatedFiles = validateProjectFiles(files, deps.limits);
    const storedKeys: string[] = [];

    try {
      const storedDocuments = [];
      for (const file of validatedFiles) {
        const stored = await deps.storage.store({
          workspaceId,
          extension: file.extension,
          buffer: file.buffer,
        });
        storedKeys.push(stored.storageKey);
        storedDocuments.push({
          originalName: file.originalName,
          storageKey: stored.storageKey,
          mimeType: file.mimeType,
          fileSize: stored.byteLength,
          uploadedAt: new Date(),
        });
      }

      const [task] = await Task.create([
        {
          title: input.title,
          prompt: input.prompt,
          status: "draft",
          documents: storedDocuments,
          workspaceId,
          salesforceConnectionId: org.salesforceConnectionId,
          organizationName: org.organizationName,
          createdBy: userId,
          updatedBy: userId,
        },
      ]);

      if (!task) {
        throw new AppError("Unable to create task", 500);
      }

      await task.populate("createdBy", "fullName");
      await task.populate("updatedBy", "fullName");
      return toPublicTask(task);
    } catch (error) {
      await cleanupStoredDocuments(deps.storage, storedKeys);
      throw error;
    }
  }

  async function listTasks(
    userId: string,
    query: ListTasksQuery,
  ): Promise<{
    tasks: PublicTask[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof Task> = { workspaceId: query.workspaceId };

    if (query.status) {
      filter.status = query.status;
    }
    if (query.salesforceConnectionId) {
      if (!mongoose.isValidObjectId(query.salesforceConnectionId)) {
        throw new AppError("Salesforce connection not found", 404);
      }
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }
    if (query.search) {
      filter.title = { $regex: escapeRegex(query.search), $options: "i" };
    }

    const [tasks, total] = await Promise.all([
      Task.find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("createdBy", "fullName")
        .populate("updatedBy", "fullName"),
      Task.countDocuments(filter),
    ]);

    return {
      tasks: tasks.map(toPublicTask),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 0,
      },
    };
  }

  async function getTask(
    userId: string,
    workspaceId: string,
    taskId: string,
  ): Promise<PublicTask> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const task = await loadTaskForWorkspace(workspaceId, taskId);
    return toPublicTask(task);
  }

  async function deleteTask(
    userId: string,
    workspaceId: string,
    taskId: string,
  ): Promise<void> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const task = await loadTaskForWorkspace(workspaceId, taskId);
    const storageKeys = task.documents.map((document) => document.storageKey);
    await Task.deleteOne({ _id: task._id, workspaceId });
    await cleanupStoredDocuments(deps.storage, storageKeys);
  }

  return {
    createTask,
    listTasks,
    getTask,
    deleteTask,
  };
}
