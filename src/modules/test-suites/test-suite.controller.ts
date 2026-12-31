import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import type { IncomingProjectFile } from "../projects/project-file.validation.js";
import type { createTestSuiteService } from "./test-suite.service.js";
import {
  createTestSuiteSchema,
  listTestSuitesQuerySchema,
  testSuiteIdParamSchema,
  testSuiteWorkspaceQuerySchema,
} from "./test-suite.validation.js";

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

export function createTestSuiteController(
  service: ReturnType<typeof createTestSuiteService>,
) {
  return {
    create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = testSuiteWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const payload = createTestSuiteSchema.parse({
          name: req.body.name,
          prompt: req.body.prompt,
        });
        const testSuite = await service.createTestSuite(
          req.authUserId,
          workspaceId,
          payload,
          readUploadedFiles(req),
        );
        sendSuccess(res, { testSuite }, {
          message: "Test suite created successfully",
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
        const query = listTestSuitesQuerySchema.parse(req.query);
        const result = await service.listTestSuites(req.authUserId, query);
        sendSuccess(res, result, { message: "Test suites retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },

    getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const { workspaceId } = testSuiteWorkspaceQuerySchema.parse({
          workspaceId: req.workspaceMembership?.workspaceId ?? req.query.workspaceId,
        });
        const { testSuiteId } = testSuiteIdParamSchema.parse({
          testSuiteId: normalizeParam(req.params.testSuiteId),
        });
        const testSuite = await service.getTestSuite(
          req.authUserId,
          workspaceId,
          testSuiteId,
        );
        sendSuccess(res, { testSuite }, { message: "Test suite retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },
  };
}
