import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import {
  projectIdParamSchema,
  projectWorkspaceQuerySchema,
} from "../projects/project.validation.js";
import type { createProjectAnalysisService } from "./project-analysis.service.js";
import {
  createUserStorySchema,
  generateUserStoriesSchema,
  listUserStoriesQuerySchema,
  rejectTechnicalDesignSchema,
  rejectUserStorySchema,
  startRequirementAnalysisSchema,
  startTechnicalDesignSchema,
  technicalDesignJobQuerySchema,
  updateTechnicalDesignSchema,
  updateUserStorySchema,
} from "./project-analysis.validation.js";

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function createProjectAnalysisController(
  service: ReturnType<typeof createProjectAnalysisService>,
) {
  return {
    startDocumentProcessing: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const result = await service.startDocumentProcessing(
          req.authUserId,
          workspaceId,
          projectId,
        );
        sendSuccess(res, result, {
          message: "Document processing started",
          status: 202,
        });
      } catch (error) {
        next(error);
      }
    },

    getDocumentProcessing: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const result = await service.getDocumentProcessing(
          req.authUserId,
          workspaceId,
          projectId,
        );
        sendSuccess(res, result, { message: "Document processing status retrieved" });
      } catch (error) {
        next(error);
      }
    },

    startRequirementAnalysis: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = startRequirementAnalysisSchema.parse(req.body ?? {});
        const job = await service.startRequirementAnalysis(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { job }, { message: "Requirement analysis started", status: 202 });
      } catch (error) {
        next(error);
      }
    },

    getRequirementAnalysis: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const job = await service.getRequirementAnalysis(
          req.authUserId,
          workspaceId,
          projectId,
        );
        sendSuccess(res, { job }, { message: "Requirement analysis retrieved" });
      } catch (error) {
        next(error);
      }
    },

    generateUserStories: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = generateUserStoriesSchema.parse(req.body ?? {});
        const job = await service.generateUserStories(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { job }, { message: "User story generation started", status: 202 });
      } catch (error) {
        next(error);
      }
    },

    getStoryGeneration: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const job = await service.getStoryGeneration(
          req.authUserId,
          workspaceId,
          projectId,
        );
        sendSuccess(res, { job }, { message: "User story generation status retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listUserStories: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const query = listUserStoriesQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const stories = await service.listUserStories(
          req.authUserId,
          query.workspaceId,
          projectId,
          query.status,
        );
        sendSuccess(res, { stories }, { message: "User stories retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getUserStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const story = await service.getUserStory(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.storyId) ?? ""),
        );
        sendSuccess(res, { story }, { message: "User story retrieved" });
      } catch (error) {
        next(error);
      }
    },

    createUserStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = createUserStorySchema.parse(req.body);
        const story = await service.createUserStory(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { story }, { message: "User story created", status: 201 });
      } catch (error) {
        next(error);
      }
    },

    deleteUserStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        await service.deleteUserStory(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.storyId) ?? ""),
        );
        sendSuccess(res, {}, { message: "User story deleted" });
      } catch (error) {
        next(error);
      }
    },

    updateUserStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = updateUserStorySchema.parse(req.body);
        const story = await service.updateUserStory(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.storyId) ?? ""),
          payload,
        );
        sendSuccess(res, { story }, { message: "User story updated" });
      } catch (error) {
        next(error);
      }
    },

    approveUserStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const story = await service.setStoryStatus(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.storyId) ?? ""),
          "approved",
        );
        sendSuccess(res, { story }, { message: "User story approved" });
      } catch (error) {
        next(error);
      }
    },

    rejectUserStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = rejectUserStorySchema.parse(req.body ?? {});
        const story = await service.setStoryStatus(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.storyId) ?? ""),
          "rejected",
          payload.reviewNote,
        );
        sendSuccess(res, { story }, { message: "User story rejected" });
      } catch (error) {
        next(error);
      }
    },

    startTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = startTechnicalDesignSchema.parse(req.body ?? {});
        const job = await service.startTechnicalDesignGeneration(
          req.authUserId,
          workspaceId,
          projectId,
          payload,
        );
        sendSuccess(res, { job }, { message: "Technical design generation started", status: 202 });
      } catch (error) {
        next(error);
      }
    },

    getTechnicalDesignGeneration: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId, storyId } = technicalDesignJobQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const job = await service.getTechnicalDesignGeneration(
          req.authUserId,
          workspaceId,
          projectId,
          storyId,
        );
        sendSuccess(res, { job }, { message: "Technical design generation status retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listTechnicalDesigns: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const designs = await service.listTechnicalDesigns(
          req.authUserId,
          workspaceId,
          projectId,
        );
        sendSuccess(res, { designs }, { message: "Technical designs retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const result = await service.getTechnicalDesign(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.designId) ?? ""),
        );
        sendSuccess(res, result, { message: "Technical design retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getTechnicalDesignByStory: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const design = await service.getTechnicalDesignByStory(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.storyId) ?? ""),
        );
        sendSuccess(res, { design }, { message: "Technical design retrieved" });
      } catch (error) {
        next(error);
      }
    },

    updateTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = updateTechnicalDesignSchema.parse(req.body);
        const design = await service.updateTechnicalDesign(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.designId) ?? ""),
          payload,
        );
        sendSuccess(res, { design }, { message: "Technical design updated" });
      } catch (error) {
        next(error);
      }
    },

    regenerateTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = startTechnicalDesignSchema.parse(req.body ?? {});
        const job = await service.regenerateTechnicalDesign(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.designId) ?? ""),
          payload,
        );
        sendSuccess(res, { job }, { message: "Technical design regeneration started", status: 202 });
      } catch (error) {
        next(error);
      }
    },

    approveTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const design = await service.setTechnicalDesignStatus(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.designId) ?? ""),
          "approved",
        );
        sendSuccess(res, { design }, { message: "Technical design approved" });
      } catch (error) {
        next(error);
      }
    },

    reopenTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const design = await service.reopenTechnicalDesign(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.designId) ?? ""),
        );
        sendSuccess(res, { design }, { message: "Technical design reopened" });
      } catch (error) {
        next(error);
      }
    },

    rejectTechnicalDesign: async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.authUserId) throw new Error("Missing auth user");
        const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
        const { projectId } = projectIdParamSchema.parse({
          projectId: normalizeParam(req.params.projectId),
        });
        const payload = rejectTechnicalDesignSchema.parse(req.body ?? {});
        const design = await service.setTechnicalDesignStatus(
          req.authUserId,
          workspaceId,
          projectId,
          String(normalizeParam(req.params.designId) ?? ""),
          "rejected",
          payload.reviewNote,
        );
        sendSuccess(res, { design }, { message: "Technical design rejected" });
      } catch (error) {
        next(error);
      }
    },
  };
}
