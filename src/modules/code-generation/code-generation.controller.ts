import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import {
  projectIdParamSchema,
  projectWorkspaceQuerySchema,
} from "../projects/project.validation.js";
import type { createCodeGenerationService } from "./code-generation.service.js";
import {
  codeGenerationQuerySchema,
  rejectGeneratedArtifactSchema,
  startCodeGenerationSchema,
  updateGeneratedArtifactSchema,
} from "./code-generation.validation.js";

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function createCodeGenerationController(
  service: ReturnType<typeof createCodeGenerationService>,
) {
  return {
    start: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = startCodeGenerationSchema.parse(req.body ?? {});
        const job = await service.startCodeGeneration(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { job }, { message: "Code generation started", status: 202 });
      } catch (error) {
        next(error);
      }
    },

    getJob: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId, designId } = codeGenerationQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const job = await service.getCodeGeneration(
          req.authUserId,
          workspaceId,
          projectId,
          designId,
        );
        sendSuccess(res, { job }, { message: "Code generation status retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listArtifacts: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const artifacts = await service.listArtifacts(req.authUserId, workspaceId, projectId);
        sendSuccess(res, { artifacts }, { message: "Generated artifacts retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getArtifact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const result = await service.getArtifact(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.artifactId) ?? ""),
        );
        sendSuccess(res, result, { message: "Generated artifact retrieved" });
      } catch (error) {
        next(error);
      }
    },

    updateArtifact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = updateGeneratedArtifactSchema.parse(req.body);
        const artifact = await service.updateArtifact(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.artifactId) ?? ""),
          payload,
        );
        sendSuccess(res, { artifact }, { message: "Generated artifact updated" });
      } catch (error) {
        next(error);
      }
    },

    regenerate: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = startCodeGenerationSchema.parse(req.body ?? {});
        const job = await service.regenerateArtifacts(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { job }, { message: "Code generation regeneration started", status: 202 });
      } catch (error) {
        next(error);
      }
    },

    approveArtifact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const artifact = await service.setArtifactStatus(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.artifactId) ?? ""),
          "approved",
        );
        sendSuccess(res, { artifact }, { message: "Generated artifact approved" });
      } catch (error) {
        next(error);
      }
    },

    rejectArtifact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = rejectGeneratedArtifactSchema.parse(req.body ?? {});
        const artifact = await service.setArtifactStatus(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.artifactId) ?? ""),
          "rejected",
          payload.reviewNote,
        );
        sendSuccess(res, { artifact }, { message: "Generated artifact rejected" });
      } catch (error) {
        next(error);
      }
    },

    downloadZip: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId, designId } = codeGenerationQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const file = await service.downloadZip(
          req.authUserId,
          workspaceId,
          projectId,
          designId,
        );
        res.setHeader("Content-Type", file.mimeType);
        res.setHeader("Content-Length", String(file.body.length));
        res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        res.status(200).send(file.body);
      } catch (error) {
        next(error);
      }
    },
  };
}
