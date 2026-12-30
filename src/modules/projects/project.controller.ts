import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { AppError } from "../../middleware/error-handler.js";
import type { IncomingProjectFile } from "./project-file.validation.js";
import type { createProjectService } from "./project.service.js";
import {
  createProjectSchema,
  listProjectsQuerySchema,
  projectDocumentIdParamSchema,
  projectIdParamSchema,
  projectWorkspaceQuerySchema,
  updateProjectSchema,
} from "./project.validation.js";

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

function contentDisposition(filename: string): string {
  const asciiName = filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  return `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export function createProjectController(
  service: ReturnType<typeof createProjectService>,
) {
  return {
    create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const payload = createProjectSchema.parse(req.body);
        const project = await service.createProject(
          req.authUserId,
          workspaceId,
          payload,
          readUploadedFiles(req),
        );
        sendSuccess(res, { project }, {
          message: "Project created successfully",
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
        const query = listProjectsQuerySchema.parse(req.query);
        const result = await service.listProjects(req.authUserId, query);
        sendSuccess(res, result, { message: "Projects retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },

    getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const project = await service.getProject(req.authUserId, workspaceId, projectId);
        sendSuccess(res, { project }, { message: "Project retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },

    update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = updateProjectSchema.parse(req.body);
        const project = await service.updateProject(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { project }, { message: "Project updated successfully" });
      } catch (error) {
        next(error);
      }
    },

    remove: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        await service.deleteProject(req.authUserId, workspaceId, projectId);
        sendSuccess(res, {}, { message: "Project deleted successfully" });
      } catch (error) {
        next(error);
      }
    },

    addDocuments: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const project = await service.addProjectDocuments(
          req.authUserId,
          workspaceId,
          projectId,
          readUploadedFiles(req),
        );
        sendSuccess(res, { project }, { message: "Documents uploaded successfully" });
      } catch (error) {
        next(error);
      }
    },

    removeDocument: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const params = projectDocumentIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
          documentId: normalizeParam(req.params.documentId),
        });
        const project = await service.removeProjectDocument(
          req.authUserId,
          workspaceId,
          params.projectId,
          params.documentId,
        );
        sendSuccess(res, { project }, { message: "Document removed successfully" });
      } catch (error) {
        next(error);
      }
    },

    downloadDocument: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const params = projectDocumentIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
          documentId: normalizeParam(req.params.documentId),
        });
        const file = await service.getProjectDocumentFile(
          req.authUserId,
          workspaceId,
          params.projectId,
          params.documentId,
        );
        if (!file.body.length) {
          throw new AppError("Document not found", 404);
        }
        res.setHeader("Content-Type", file.mimeType);
        res.setHeader("Content-Length", String(file.fileSize));
        res.setHeader("Content-Disposition", contentDisposition(file.originalName));
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        res.status(200).send(file.body);
      } catch (error) {
        next(error);
      }
    },
  };
}
