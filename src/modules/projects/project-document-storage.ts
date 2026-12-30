import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError } from "../../middleware/error-handler.js";
import type { ProjectAllowedExtension } from "./project.constants.js";

export type StoredProjectDocument = {
  storageKey: string;
  byteLength: number;
};

export type ProjectDocumentStorage = {
  store(input: {
    workspaceId: string;
    extension: ProjectAllowedExtension;
    buffer: Buffer;
  }): Promise<StoredProjectDocument>;
  read(storageKey: string): Promise<Buffer>;
  remove(storageKey: string): Promise<void>;
};

function assertSafeStorageKey(storageKey: string): void {
  if (
    !storageKey ||
    storageKey.includes("\0") ||
    storageKey.includes("..") ||
    path.isAbsolute(storageKey)
  ) {
    throw new AppError("Invalid document storage key", 400);
  }
}

export function createMemoryProjectDocumentStorage(): ProjectDocumentStorage {
  const files = new Map<string, Buffer>();

  return {
    async store(input) {
      const storageKey = `${input.workspaceId}/${randomUUID()}${input.extension}`;
      files.set(storageKey, Buffer.from(input.buffer));
      return { storageKey, byteLength: input.buffer.length };
    },
    async read(storageKey) {
      const body = files.get(storageKey);
      if (!body) {
        throw new AppError("Document not found", 404);
      }
      return Buffer.from(body);
    },
    async remove(storageKey) {
      files.delete(storageKey);
    },
  };
}

function isInsideDirectory(rootDir: string, candidate: string): boolean {
  const relative = path.relative(rootDir, candidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export function createFilesystemProjectDocumentStorage(
  rootDir: string,
): ProjectDocumentStorage {
  const resolvedRoot = path.resolve(rootDir);

  function resolveStoragePath(storageKey: string): string {
    assertSafeStorageKey(storageKey);
    const target = path.resolve(resolvedRoot, storageKey);
    if (!isInsideDirectory(resolvedRoot, target)) {
      throw new AppError("Invalid document storage key", 400);
    }
    return target;
  }

  return {
    async store(input) {
      const storageKey = `${input.workspaceId}/${randomUUID()}${input.extension}`;
      const target = resolveStoragePath(storageKey);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, input.buffer);
      return { storageKey, byteLength: input.buffer.length };
    },
    async read(storageKey) {
      try {
        return await readFile(resolveStoragePath(storageKey));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new AppError("Document not found", 404);
        }
        throw error;
      }
    },
    async remove(storageKey) {
      try {
        await rm(resolveStoragePath(storageKey), { force: true });
      } catch {
        // Missing files are treated as already cleaned up.
      }
    },
  };
}

export async function cleanupStoredDocuments(
  storage: ProjectDocumentStorage,
  storageKeys: string[],
): Promise<void> {
  await Promise.all(storageKeys.map((storageKey) => storage.remove(storageKey)));
}
