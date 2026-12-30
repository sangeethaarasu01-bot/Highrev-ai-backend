import mongoose, { type FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import { User } from "../users/user.model.js";
import {
  cleanupStoredDocuments,
  type ProjectDocumentStorage,
} from "./project-document-storage.js";
import {
  type IncomingProjectFile,
  validateProjectFiles,
} from "./project-file.validation.js";
import { toPublicProject, type PublicProject } from "./project.mapper.js";
import { Project, type ProjectDocument } from "./project.model.js";
import type { CreateProjectInput, UpdateProjectInput } from "./project.validation.js";

export type ProjectServiceLimits = {
  maxFileBytes: number;
  maxDocuments: number;
};

export type ProjectServiceDeps = {
  storage: ProjectDocumentStorage;
  limits: ProjectServiceLimits;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

async function loadProjectForWorkspace(
  workspaceId: string,
  projectId: string,
): Promise<ProjectDocument> {
  if (!mongoose.isValidObjectId(projectId)) {
    throw new AppError("Project not found", 404);
  }

  const project = await Project.findOne({ _id: projectId, workspaceId }).populate(
    "createdBy",
    "fullName",
  );
  if (!project) {
    throw new AppError("Project not found", 404);
  }
  return project;
}

export function createProjectService(deps: ProjectServiceDeps) {
  async function createProject(
    userId: string,
    workspaceId: string,
    input: CreateProjectInput,
    files: IncomingProjectFile[],
  ): Promise<PublicProject> {
    await assertActiveWorkspaceMembership(userId, workspaceId);

    const creator = await User.findById(userId).select("fullName");
    if (!creator) {
      throw new AppError("User not found", 404);
    }

    const validatedFiles = validateProjectFiles(files, deps.limits);
    const storedKeys: string[] = [];

    try {
      const storedDocuments = [];
      for (const file of validatedFiles) {
        const stored = await deps.storage.store({
          workspaceId,
          extension: file.extension,
          buffer: file.buffer,
        });
        storedKeys.push(stored.storageKey);
        storedDocuments.push({
          originalName: file.originalName,
          storageKey: stored.storageKey,
          mimeType: file.mimeType,
          fileSize: stored.byteLength,
          uploadedAt: new Date(),
        });
      }

      const [project] = await Project.create([
        {
          projectName: input.projectName,
          projectPrompt: input.projectPrompt,
          status: "active",
          documents: storedDocuments,
          workspaceId,
          createdBy: userId,
        },
      ]);

      if (!project) {
        throw new AppError("Unable to create project", 500);
      }

      await project.populate("createdBy", "fullName");
      return toPublicProject(project);
    } catch (error) {
      await cleanupStoredDocuments(deps.storage, storedKeys);
      throw error;
    }
  }

  async function listProjects(
    userId: string,
    query: { workspaceId: string; page: number; limit: number },
  ): Promise<{
    projects: PublicProject[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof Project> = { workspaceId: query.workspaceId };

    const [projects, total] = await Promise.all([
      Project.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("createdBy", "fullName"),
      Project.countDocuments(filter),
    ]);

    return {
      projects: projects.map(toPublicProject),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 0,
      },
    };
  }

  async function getProject(
    userId: string,
    workspaceId: string,
    projectId: string,
  ): Promise<PublicProject> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const project = await loadProjectForWorkspace(workspaceId, projectId);
    return toPublicProject(project);
  }

  async function updateProject(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<PublicProject> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const project = await loadProjectForWorkspace(workspaceId, projectId);

    if (input.projectName !== undefined) {
      project.projectName = input.projectName;
    }
    if (input.projectPrompt !== undefined) {
      project.projectPrompt = input.projectPrompt;
    }
    if (input.status !== undefined) {
      project.status = input.status;
    }

    await project.save();
    return toPublicProject(project);
  }

  async function deleteProject(
    userId: string,
    workspaceId: string,
    projectId: string,
  ): Promise<void> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const project = await loadProjectForWorkspace(workspaceId, projectId);
    const storageKeys = project.documents.map((document) => document.storageKey);
    await Project.deleteOne({ _id: project._id, workspaceId });
    await cleanupStoredDocuments(deps.storage, storageKeys);
  }

  async function addProjectDocuments(
    userId: string,
    workspaceId: string,
    projectId: string,
    files: IncomingProjectFile[],
  ): Promise<PublicProject> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (files.length === 0) {
      throw new AppError("Upload at least one document", 400);
    }

    const project = await loadProjectForWorkspace(workspaceId, projectId);
    const remaining = deps.limits.maxDocuments - project.documents.length;
    if (remaining <= 0) {
      throw new AppError(
        `You can upload at most ${deps.limits.maxDocuments} documents`,
        400,
      );
    }

    const validatedFiles = validateProjectFiles(files, {
      maxFileBytes: deps.limits.maxFileBytes,
      maxDocuments: remaining,
    });
    const existingKeys = new Set(
      project.documents.map(
        (document) => `${document.originalName.toLowerCase()}:${document.fileSize}`,
      ),
    );
    for (const file of validatedFiles) {
      const duplicateKey = `${file.originalName.toLowerCase()}:${file.fileSize}`;
      if (existingKeys.has(duplicateKey)) {
        throw new AppError(`Duplicate document selected: ${file.originalName}`, 400);
      }
    }

    const storedKeys: string[] = [];
    try {
      for (const file of validatedFiles) {
        const stored = await deps.storage.store({
          workspaceId,
          extension: file.extension,
          buffer: file.buffer,
        });
        storedKeys.push(stored.storageKey);
        project.documents.push({
          originalName: file.originalName,
          storageKey: stored.storageKey,
          mimeType: file.mimeType,
          fileSize: stored.byteLength,
          uploadedAt: new Date(),
        });
      }
      await project.save();
      return toPublicProject(project);
    } catch (error) {
      await cleanupStoredDocuments(deps.storage, storedKeys);
      throw error;
    }
  }

  async function removeProjectDocument(
    userId: string,
    workspaceId: string,
    projectId: string,
    documentId: string,
  ): Promise<PublicProject> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError("Document not found", 404);
    }

    const project = await loadProjectForWorkspace(workspaceId, projectId);
    const document = project.documents.find((item) => item._id.toString() === documentId);
    if (!document) {
      throw new AppError("Document not found", 404);
    }

    const storageKey = document.storageKey;
    project.documents.pull(document._id);
    await project.save();
    await deps.storage.remove(storageKey);
    return toPublicProject(project);
  }

  async function getProjectDocumentFile(
    userId: string,
    workspaceId: string,
    projectId: string,
    documentId: string,
  ): Promise<{
    originalName: string;
    mimeType: string;
    fileSize: number;
    body: Buffer;
  }> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError("Document not found", 404);
    }

    const project = await loadProjectForWorkspace(workspaceId, projectId);
    const document = project.documents.find((item) => item._id.toString() === documentId);
    if (!document) {
      throw new AppError("Document not found", 404);
    }

    const body = await deps.storage.read(document.storageKey);
    return {
      originalName: document.originalName,
      mimeType: document.mimeType,
      fileSize: document.fileSize,
      body,
    };
  }

  return {
    createProject,
    listProjects,
    getProject,
    updateProject,
    deleteProject,
    addProjectDocuments,
    removeProjectDocument,
    getProjectDocumentFile,
  };
}
