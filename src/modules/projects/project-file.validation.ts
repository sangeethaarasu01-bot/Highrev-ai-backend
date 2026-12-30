import path from "node:path";
import { AppError } from "../../middleware/error-handler.js";
import {
  PROJECT_ALLOWED_EXTENSIONS,
  PROJECT_MIME_TYPES_BY_EXTENSION,
  PROJECT_ORIGINAL_FILENAME_MAX_LENGTH,
  type ProjectAllowedExtension,
} from "./project.constants.js";

export type IncomingProjectFile = {
  originalName: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
};

export type ValidatedProjectFile = {
  originalName: string;
  extension: ProjectAllowedExtension;
  mimeType: string;
  fileSize: number;
  buffer: Buffer;
};

const PDF_SIGNATURE = Buffer.from("%PDF");
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_SIGNATURE = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

function startsWith(buffer: Buffer, signature: Buffer): boolean {
  return buffer.length >= signature.length && buffer.subarray(0, signature.length).equals(signature);
}

export function sanitizeOriginalFilename(originalName: string): string {
  const basename = originalName.replace(/\\/g, "/").split("/").pop()?.trim() ?? "";
  let cleaned = "";
  for (const char of basename) {
    const code = char.charCodeAt(0);
    if (code >= 32 && code !== 127) {
      cleaned += char;
    }
  }
  cleaned = cleaned.trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new AppError("A document filename is required", 400);
  }
  if (cleaned.length > PROJECT_ORIGINAL_FILENAME_MAX_LENGTH) {
    throw new AppError("A document filename is too long", 400);
  }
  return cleaned;
}

export function getFileExtension(filename: string): string {
  return path.extname(filename).toLowerCase();
}

export function normalizeMimeType(mimeType: string | undefined): string {
  return (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

function isMostlyText(buffer: Buffer): boolean {
  if (buffer.length === 0) {
    return false;
  }
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) {
      return false;
    }
    if (byte < 9 || (byte > 13 && byte < 32)) {
      suspicious += 1;
    }
  }
  return suspicious / sample.length < 0.15;
}

export function detectFileKindFromSignature(
  buffer: Buffer,
): "pdf" | "ole" | "zip" | "text" | "unknown" {
  if (startsWith(buffer, PDF_SIGNATURE)) {
    return "pdf";
  }
  if (startsWith(buffer, OLE_SIGNATURE)) {
    return "ole";
  }
  if (startsWith(buffer, ZIP_SIGNATURE) || startsWith(buffer, ZIP_EMPTY_SIGNATURE)) {
    return "zip";
  }
  if (isMostlyText(buffer)) {
    return "text";
  }
  return "unknown";
}

function assertSignatureMatchesExtension(
  extension: ProjectAllowedExtension,
  buffer: Buffer,
): void {
  const kind = detectFileKindFromSignature(buffer);
  if (extension === ".pdf" && kind !== "pdf") {
    throw new AppError("The uploaded file is not a valid PDF document", 400);
  }
  if (extension === ".doc" && kind !== "ole") {
    throw new AppError("The uploaded file is not a valid Word document", 400);
  }
  if (extension === ".docx" && kind !== "zip") {
    throw new AppError("The uploaded file is not a valid Word document", 400);
  }
  if (extension === ".txt" && kind !== "text") {
    throw new AppError("The uploaded file is not a valid text document", 400);
  }
}

export function validateProjectFile(
  file: IncomingProjectFile,
  limits: { maxFileBytes: number },
): ValidatedProjectFile {
  if (!file.buffer || file.buffer.length === 0) {
    throw new AppError("Uploaded documents cannot be empty", 400);
  }

  if (file.size !== file.buffer.length) {
    throw new AppError("Uploaded document size is invalid", 400);
  }

  if (file.buffer.length > limits.maxFileBytes) {
    throw new AppError(
      `Each document must be ${Math.floor(limits.maxFileBytes / (1024 * 1024))}MB or smaller`,
      400,
    );
  }

  const originalName = sanitizeOriginalFilename(file.originalName);
  const extension = getFileExtension(originalName);
  if (!PROJECT_ALLOWED_EXTENSIONS.includes(extension as ProjectAllowedExtension)) {
    throw new AppError(
      "Unsupported file type. Upload PDF, DOC, DOCX, or TXT documents.",
      400,
    );
  }

  const allowedExtension = extension as ProjectAllowedExtension;
  const mimeType = normalizeMimeType(file.mimeType);
  const allowedMimes = PROJECT_MIME_TYPES_BY_EXTENSION[allowedExtension];
  if (mimeType && !allowedMimes.includes(mimeType)) {
    throw new AppError(
      "Unsupported file type. Upload PDF, DOC, DOCX, or TXT documents.",
      400,
    );
  }

  assertSignatureMatchesExtension(allowedExtension, file.buffer);

  return {
    originalName,
    extension: allowedExtension,
    mimeType: mimeType || allowedMimes[0]!,
    fileSize: file.buffer.length,
    buffer: file.buffer,
  };
}

export function validateProjectFiles(
  files: IncomingProjectFile[],
  limits: { maxFileBytes: number; maxDocuments: number },
): ValidatedProjectFile[] {
  if (files.length > limits.maxDocuments) {
    throw new AppError(
      `You can upload at most ${limits.maxDocuments} documents`,
      400,
    );
  }

  const seen = new Set<string>();
  const validated: ValidatedProjectFile[] = [];

  for (const file of files) {
    const next = validateProjectFile(file, { maxFileBytes: limits.maxFileBytes });
    const duplicateKey = `${next.originalName.toLowerCase()}:${next.fileSize}`;
    if (seen.has(duplicateKey)) {
      throw new AppError(`Duplicate document selected: ${next.originalName}`, 400);
    }
    seen.add(duplicateKey);
    validated.push(next);
  }

  return validated;
}
