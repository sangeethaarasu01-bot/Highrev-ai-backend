import { createHash } from "node:crypto";
import type { Logger } from "pino";
import { AppError } from "../../middleware/error-handler.js";
import type { ProjectDocumentStorage } from "../projects/project-document-storage.js";
import { Project } from "../projects/project.model.js";
import { extractDocumentText } from "./document-text.extractor.js";
import { ProjectDocumentExtraction } from "./models/project-document-extraction.model.js";

export type DocumentExtractionProcessorDeps = {
  storage: ProjectDocumentStorage;
  logger?: Logger;
};

export function createDocumentExtractionProcessor(
  deps: DocumentExtractionProcessorDeps,
) {
  async function run(projectId: string): Promise<void> {
    const project = await Project.findById(projectId);
    if (!project) {
      return;
    }

    const pending = await ProjectDocumentExtraction.find({
      projectId: project._id,
      workspaceId: project.workspaceId,
      status: { $in: ["pending", "processing"] },
    });

    for (const extraction of pending) {
      const document = project.documents.find(
        (item) => item._id.toString() === extraction.documentId.toString(),
      );
      if (!document) {
        extraction.status = "failed";
        extraction.errorMessage = "Document is no longer attached to this project";
        extraction.errorCode = "DOCUMENT_MISSING";
        extraction.failedAt = new Date();
        await extraction.save();
        continue;
      }

      extraction.status = "processing";
      extraction.startedAt = new Date();
      extraction.errorMessage = undefined;
      extraction.errorCode = undefined;
      await extraction.save();

      try {
        const buffer = await deps.storage.read(document.storageKey);
        const extracted = await extractDocumentText({
          originalName: document.originalName,
          buffer,
        });
        extraction.status = "completed";
        extraction.extractedText = extracted.text;
        extraction.charCount = extracted.charCount;
        extraction.textHash = createHash("sha256").update(extracted.text).digest("hex");
        extraction.completedAt = new Date();
        await extraction.save();
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Document text extraction failed";
        deps.logger?.error(
          { projectId, documentId: extraction.documentId.toString(), error: message },
          "Project document extraction failed",
        );
        extraction.status = "failed";
        extraction.extractedText = "";
        extraction.charCount = 0;
        extraction.errorMessage = message;
        extraction.errorCode =
          error instanceof AppError ? String(error.statusCode) : "DOCUMENT_EXTRACTION_FAILED";
        extraction.failedAt = new Date();
        await extraction.save();
      }
    }
  }

  return { run };
}
