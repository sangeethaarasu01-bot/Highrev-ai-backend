import type { NextFunction, Request, Response } from "express";
import multer, { MulterError } from "multer";
import type { Env } from "../../config/env.js";
import { AppError } from "../../middleware/error-handler.js";
import { PROJECT_ALLOWED_EXTENSIONS } from "./project.constants.js";
import { getFileExtension, normalizeMimeType } from "./project-file.validation.js";

export function createProjectUploadMiddleware(env: Env) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: env.PROJECT_MAX_FILE_BYTES,
      files: env.PROJECT_MAX_DOCUMENTS,
    },
    fileFilter(_req, file, callback) {
      const extension = getFileExtension(file.originalname);
      const mimeType = normalizeMimeType(file.mimetype);
      if (!PROJECT_ALLOWED_EXTENSIONS.includes(extension as (typeof PROJECT_ALLOWED_EXTENSIONS)[number])) {
        callback(
          new AppError(
            "Unsupported file type. Upload PDF, DOC, DOCX, or TXT documents.",
            400,
          ),
        );
        return;
      }
      if (
        mimeType &&
        mimeType !== "application/octet-stream" &&
        !mimeType.startsWith("application/") &&
        !mimeType.startsWith("text/")
      ) {
        callback(
          new AppError(
            "Unsupported file type. Upload PDF, DOC, DOCX, or TXT documents.",
            400,
          ),
        );
        return;
      }
      callback(null, true);
    },
  });

  const parseFiles = upload.array("documents", env.PROJECT_MAX_DOCUMENTS);

  return (req: Request, res: Response, next: NextFunction): void => {
    parseFiles(req, res, (error: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (error instanceof MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(
            new AppError(
              `Each document must be ${Math.floor(env.PROJECT_MAX_FILE_BYTES / (1024 * 1024))}MB or smaller`,
              400,
            ),
          );
          return;
        }
        if (error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE") {
          next(
            new AppError(
              `You can upload at most ${env.PROJECT_MAX_DOCUMENTS} documents`,
              400,
            ),
          );
          return;
        }
        next(new AppError("File upload failed", 400));
        return;
      }
      next(error);
    });
  };
}
