import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../utils/api-response.js";
import { projectWorkspaceQuerySchema } from "../projects/project.validation.js";
import type { StoryRef } from "../story-workspace/story-workspace.service.js";
import type { createDeploymentService } from "./deployment.service.js";

const startSchema = z.object({
  mode: z.enum(["validate", "deploy"]),
  connectionId: z.string().min(1).max(40),
  fingerprint: z.string().min(1).max(128),
});

const includeSchema = z.object({ included: z.boolean() });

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
      sendSuccess(res, { deployment: await work(ref, req) }, { status });
    } catch (error) {
      next(error);
    }
  };
}

export function createDeploymentController(service: ReturnType<typeof createDeploymentService>) {
  return {
    get: handle((ref) => service.get(ref)),
    start: handle((ref, req) => service.start(ref, startSchema.parse(req.body)), 202),
    setIncluded: handle((ref, req) =>
      service.setIncluded(ref, String(req.params.artifactId ?? ""), includeSchema.parse(req.body).included),
    ),
  };
}
