import { describe, expect, it } from "vitest";
import {
  detectFileKindFromSignature,
  sanitizeOriginalFilename,
  validateProjectFile,
  validateProjectFiles,
} from "../src/modules/projects/project-file.validation.js";

const limits = { maxFileBytes: 1024 * 1024, maxDocuments: 3 };

function pdfBuffer(): Buffer {
  return Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n");
}

function txtBuffer(content = "Project requirements"): Buffer {
  return Buffer.from(content, "utf8");
}

function oleBuffer(): Buffer {
  return Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.alloc(48, 1),
  ]);
}

function zipBuffer(): Buffer {
  return Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(48, 1)]);
}

describe("project file validation", () => {
  it("sanitizes path-like original filenames", () => {
    expect(sanitizeOriginalFilename("..\\uploads\\../secret.pdf")).toBe("secret.pdf");
    expect(sanitizeOriginalFilename("/tmp/notes.txt")).toBe("notes.txt");
  });

  it("rejects empty or traversal-only filenames", () => {
    expect(() => sanitizeOriginalFilename("..")).toThrow(/filename is required/i);
    expect(() => sanitizeOriginalFilename("")).toThrow(/filename is required/i);
  });

  it("detects common document signatures", () => {
    expect(detectFileKindFromSignature(pdfBuffer())).toBe("pdf");
    expect(detectFileKindFromSignature(oleBuffer())).toBe("ole");
    expect(detectFileKindFromSignature(zipBuffer())).toBe("zip");
    expect(detectFileKindFromSignature(txtBuffer())).toBe("text");
  });

  it("accepts allowed document types", () => {
    const pdf = validateProjectFile(
      {
        originalName: "brief.pdf",
        mimeType: "application/pdf",
        size: pdfBuffer().length,
        buffer: pdfBuffer(),
      },
      limits,
    );
    expect(pdf.extension).toBe(".pdf");

    const docx = validateProjectFile(
      {
        originalName: "scope.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: zipBuffer().length,
        buffer: zipBuffer(),
      },
      limits,
    );
    expect(docx.extension).toBe(".docx");
  });

  it("rejects unsupported extensions and mismatched signatures", () => {
    expect(() =>
      validateProjectFile(
        {
          originalName: "payload.exe",
          mimeType: "application/octet-stream",
          size: pdfBuffer().length,
          buffer: pdfBuffer(),
        },
        limits,
      ),
    ).toThrow(/unsupported file type/i);

    expect(() =>
      validateProjectFile(
        {
          originalName: "fake.pdf",
          mimeType: "application/pdf",
          size: txtBuffer().length,
          buffer: txtBuffer(),
        },
        limits,
      ),
    ).toThrow(/not a valid PDF/i);
  });

  it("rejects oversized files and empty files", () => {
    expect(() =>
      validateProjectFile(
        {
          originalName: "empty.txt",
          mimeType: "text/plain",
          size: 0,
          buffer: Buffer.alloc(0),
        },
        limits,
      ),
    ).toThrow(/cannot be empty/i);

    const oversized = Buffer.alloc(limits.maxFileBytes + 1, 65);
    expect(() =>
      validateProjectFile(
        {
          originalName: "too-big.txt",
          mimeType: "text/plain",
          size: oversized.length,
          buffer: oversized,
        },
        limits,
      ),
    ).toThrow(/or smaller/i);
  });

  it("rejects duplicate files and too many documents", () => {
    const file = {
      originalName: "notes.txt",
      mimeType: "text/plain",
      size: txtBuffer().length,
      buffer: txtBuffer(),
    };
    expect(() => validateProjectFiles([file, file], limits)).toThrow(/duplicate document/i);
    expect(() =>
      validateProjectFiles([file, { ...file, originalName: "a.txt" }, { ...file, originalName: "b.txt" }, { ...file, originalName: "c.txt" }], limits),
    ).toThrow(/at most 3 documents/i);
  });
});
