import type { TaskDocument, TaskDocumentFile } from "./task.model.js";
import { TASK_STATUS_LABELS, type TaskStatus } from "./task.constants.js";

export type PublicTaskUser = {
  id: string;
  fullName: string;
};

export type PublicTaskDocument = {
  id: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
};

export type PublicTask = {
  id: string;
  workspaceId: string;
  title: string;
  prompt: string;
  status: TaskStatus;
  statusLabel: string;
  source: string;
  documents: PublicTaskDocument[];
  documentCount: number;
  salesforceConnectionId: string | null;
  organizationName: string | null;
  createdBy: PublicTaskUser;
  updatedBy: PublicTaskUser;
  createdAt: string;
  updatedAt: string;
};

type PopulatedUser = {
  _id: { toString(): string };
  fullName?: string;
};

function toPublicDocument(document: TaskDocumentFile): PublicTaskDocument {
  return {
    id: document._id.toString(),
    originalName: document.originalName,
    mimeType: document.mimeType,
    fileSize: document.fileSize,
    uploadedAt: document.uploadedAt.toISOString(),
  };
}

function toPublicUser(
  user: TaskDocument["createdBy"] | PopulatedUser,
): PublicTaskUser {
  if (typeof user === "object" && user && "fullName" in user) {
    const populated = user as PopulatedUser;
    return {
      id: populated._id.toString(),
      fullName: populated.fullName?.trim() || "Unknown",
    };
  }
  return {
    id: user.toString(),
    fullName: "Unknown",
  };
}

function sourceLabel(documents: PublicTaskDocument[]): string {
  const first = documents[0]?.originalName?.trim();
  if (!first) {
    return "Manual";
  }
  return first.replace(/\.[^.]+$/, "") || first;
}

export function toPublicTask(task: TaskDocument): PublicTask {
  const documents = task.documents.map(toPublicDocument);
  return {
    id: task._id.toString(),
    workspaceId: task.workspaceId.toString(),
    title: task.title,
    prompt: task.prompt,
    status: task.status,
    statusLabel: TASK_STATUS_LABELS[task.status],
    source: sourceLabel(documents),
    documents,
    documentCount: documents.length,
    salesforceConnectionId: task.salesforceConnectionId?.toString() ?? null,
    organizationName: task.organizationName?.trim() || null,
    createdBy: toPublicUser(task.createdBy),
    updatedBy: toPublicUser(task.updatedBy),
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}
