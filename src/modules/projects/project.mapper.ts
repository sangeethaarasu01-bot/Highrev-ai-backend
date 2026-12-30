import type { ProjectDocument, ProjectDocumentFile } from "./project.model.js";

export type PublicProjectCreator = {
  id: string;
  fullName: string;
};

export type PublicProjectDocument = {
  id: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
};

export type PublicProject = {
  id: string;
  workspaceId: string;
  projectName: string;
  projectPrompt: string;
  status: string;
  documents: PublicProjectDocument[];
  documentCount: number;
  createdBy: PublicProjectCreator;
  createdAt: string;
  updatedAt: string;
};

type PopulatedCreator = {
  _id: { toString(): string };
  fullName?: string;
};

function toPublicDocument(document: ProjectDocumentFile): PublicProjectDocument {
  return {
    id: document._id.toString(),
    originalName: document.originalName,
    mimeType: document.mimeType,
    fileSize: document.fileSize,
    uploadedAt: document.uploadedAt.toISOString(),
  };
}

function toPublicCreator(
  createdBy: ProjectDocument["createdBy"] | PopulatedCreator,
): PublicProjectCreator {
  if (typeof createdBy === "object" && createdBy && "fullName" in createdBy) {
    const populated = createdBy as PopulatedCreator;
    return {
      id: populated._id.toString(),
      fullName: populated.fullName?.trim() || "Unknown",
    };
  }
  return {
    id: createdBy.toString(),
    fullName: "Unknown",
  };
}

export function toPublicProject(project: ProjectDocument): PublicProject {
  const documents = project.documents.map(toPublicDocument);
  return {
    id: project._id.toString(),
    workspaceId: project.workspaceId.toString(),
    projectName: project.projectName,
    projectPrompt: project.projectPrompt,
    status: project.status,
    documents,
    documentCount: documents.length,
    createdBy: toPublicCreator(project.createdBy),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}
