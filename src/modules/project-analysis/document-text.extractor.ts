import mammoth from "mammoth";
import { PDFParse, PasswordException } from "pdf-parse";
import WordExtractor from "word-extractor";
import { AppError } from "../../middleware/error-handler.js";
import {
  detectFileKindFromSignature,
  getFileExtension,
} from "../projects/project-file.validation.js";
import type { ProjectAllowedExtension } from "../projects/project.constants.js";

export type ExtractedDocumentText = {
  text: string;
  charCount: number;
};

function decodeTextBuffer(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString("utf16le");
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.alloc(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1] ?? 0;
      swapped[i - 1] = buffer[i] ?? 0;
    }
    return swapped.toString("utf16le");
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    return buffer.subarray(3).toString("utf8");
  }
  return buffer.toString("utf8");
}

function normalizeExtractedText(text: string): string {
  return text.replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim();
}

function isPasswordError(error: unknown): boolean {
  if (error instanceof PasswordException) {
    return true;
  }
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return (
    message.includes("password") ||
    message.includes("encrypted") ||
    message.includes("encrypt")
  );
}

function failCorrupt(format: string, error?: unknown): never {
  const detail =
    error instanceof Error && error.message.trim()
      ? ` (${error.message})`
      : "";
  throw new AppError(
    `The ${format} document is corrupted or could not be read${detail}`,
    400,
  );
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.text ?? "";
  } catch (error) {
    if (isPasswordError(error)) {
      throw new AppError(
        "This PDF is password-protected and cannot be processed",
        400,
      );
    }
    failCorrupt("PDF", error);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function extractDocx(buffer: Buffer): Promise<string> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    return result.value ?? "";
  } catch (error) {
    if (isPasswordError(error)) {
      throw new AppError(
        "This Word document is password-protected and cannot be processed",
        400,
      );
    }
    failCorrupt("DOCX", error);
  }
}

async function extractDoc(buffer: Buffer): Promise<string> {
  try {
    const extractor = new WordExtractor();
    const document = await extractor.extract(buffer);
    return document.getBody() ?? "";
  } catch (error) {
    if (isPasswordError(error)) {
      throw new AppError(
        "This Word document is password-protected and cannot be processed",
        400,
      );
    }
    failCorrupt("DOC", error);
  }
}

export async function extractDocumentText(input: {
  originalName: string;
  buffer: Buffer;
}): Promise<ExtractedDocumentText> {
  if (!input.buffer.length) {
    throw new AppError("Uploaded documents cannot be empty", 400);
  }

  const extension = getFileExtension(input.originalName) as ProjectAllowedExtension;
  const kind = detectFileKindFromSignature(input.buffer);

  if (extension === ".pdf") {
    if (kind !== "pdf") {
      throw new AppError("The uploaded file is not a valid PDF document", 400);
    }
    const text = normalizeExtractedText(await extractPdf(input.buffer));
    if (!text) {
      throw new AppError("The PDF document contains no extractable text", 400);
    }
    return { text, charCount: text.length };
  }

  if (extension === ".docx") {
    if (kind !== "zip") {
      throw new AppError("The uploaded file is not a valid Word document", 400);
    }
    const text = normalizeExtractedText(await extractDocx(input.buffer));
    if (!text) {
      throw new AppError("The Word document contains no extractable text", 400);
    }
    return { text, charCount: text.length };
  }

  if (extension === ".doc") {
    if (kind !== "ole") {
      throw new AppError("The uploaded file is not a valid Word document", 400);
    }
    const text = normalizeExtractedText(await extractDoc(input.buffer));
    if (!text) {
      throw new AppError("The Word document contains no extractable text", 400);
    }
    return { text, charCount: text.length };
  }

  if (extension === ".txt") {
    if (kind !== "text") {
      throw new AppError("The uploaded file is not a valid text document", 400);
    }
    const text = normalizeExtractedText(decodeTextBuffer(input.buffer));
    if (!text) {
      throw new AppError("The text document is empty", 400);
    }
    return { text, charCount: text.length };
  }

  throw new AppError(
    "Unsupported file type. Upload PDF, DOC, DOCX, or TXT documents.",
    400,
  );
}
