import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../utils/api-response.js";
import { projectWorkspaceQuerySchema } from "../projects/project.validation.js";
import { RECORD_LIMITS } from "./story-workspace.prompt.js";
import type { createStoryWorkspaceService, StoryRef } from "./story-workspace.service.js";
import { WORKSPACE_SECTIONS } from "./story-workspace.types.js";

const sectionSchema = z.enum(WORKSPACE_SECTIONS);

const chatSchema = z.object({
  section: sectionSchema,
  message: z.string().trim().min(1).max(4000),
  artifactId: z.string().max(40).optional(),
});

const recordsSchema = z.object({
  records: z
    .array(
      z
        .object({
          id: z.string().max(64).optional(),
          objectApiName: z.string().trim().min(1).max(RECORD_LIMITS.name),
          purpose: z.string().trim().max(RECORD_LIMITS.purpose).default(""),
          fields: z.array(z.string().trim().min(1).max(RECORD_LIMITS.name)).min(1).max(RECORD_LIMITS.fields),
          rows: z.array(z.array(z.string().max(RECORD_LIMITS.cell))).max(RECORD_LIMITS.rows),
        })
        .refine((set) => set.rows.every((row) => row.length === set.fields.length), {
          message: "Each row needs one value per field",
        }),
    )
    .max(RECORD_LIMITS.sets),
});

const runSchema = z.object({
  scenarioIds: z.array(z.string().min(1).max(64)).max(20).optional(),
});

const completionSchema = z.object({ completed: z.boolean() });

function handle(work: (ref: StoryRef, req: Request) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.authUserId) throw new Error("Missing auth user");
      const { workspaceId } = projectWorkspaceQuerySchema.parse(req.query);
      const ref = {
        userId: req.authUserId,
        workspaceId,
        projectId: String(req.params.projectId ?? ""),
        storyId: String(req.params.storyId ?? ""),
      };
      sendSuccess(res, await work(ref, req), { status });
    } catch (error) {
      next(error);
    }
  };
}

export function createStoryWorkspaceController(service: ReturnType<typeof createStoryWorkspaceService>) {
  const wrap = (work: (ref: StoryRef, req: Request) => Promise<unknown>, status?: number) =>
    handle(async (ref, req) => ({ workspace: await work(ref, req) }), status);

  return {
    get: wrap((ref) => service.getWorkspace(ref)),
    generateRecords: wrap((ref) => service.generateRecords(ref), 202),
    saveRecords: wrap((ref, req) => service.saveRecords(ref, recordsSchema.parse(req.body).records)),
    generateTests: wrap((ref) => service.generateTests(ref), 202),
    runTests: wrap((ref, req) => service.startTestRun(ref, runSchema.parse(req.body ?? {}).scenarioIds), 202),
    deleteTest: wrap((ref, req) => service.deleteTest(ref, String(req.params.scenarioId ?? ""))),
    generateDocument: wrap((ref) => service.generateDocument(ref), 202),
    sendMessage: wrap((ref, req) => service.sendMessage(ref, chatSchema.parse(req.body)), 202),
    clearChat: wrap((ref, req) => service.clearChat(ref, sectionSchema.parse(req.params.section))),
    setCompleted: handle(async (ref, req) => ({
      story: await service.setCompleted(ref, completionSchema.parse(req.body).completed),
    })),
  };
}
