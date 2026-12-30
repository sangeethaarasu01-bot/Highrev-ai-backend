import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractDocumentText } from "../src/modules/project-analysis/document-text.extractor.js";
import {
  docxBufferWithText,
  oleBuffer,
  pdfBufferWithText,
  pngBuffer,
  txtBuffer,
} from "./document-fixtures.js";

describe("document text extraction", () => {
  it("extracts TXT content", async () => {
    const result = await extractDocumentText({
      originalName: "brief.txt",
      buffer: txtBuffer("CPQ must support subscriptions."),
    });
    expect(result.text).toContain("CPQ must support subscriptions.");
    expect(result.charCount).toBeGreaterThan(0);
  });

  it("extracts PDF text", async () => {
    const result = await extractDocumentText({
      originalName: "brief.pdf",
      buffer: pdfBufferWithText("Hello PDF requirement"),
    });
    expect(result.text).toMatch(/Hello PDF requirement/i);
  });

  it("extracts DOCX text", async () => {
    const result = await extractDocumentText({
      originalName: "brief.docx",
      buffer: await docxBufferWithText("Hello DOCX requirement"),
    });
    expect(result.text).toContain("Hello DOCX requirement");
  });

  it("extracts DOC text", async () => {
    const buffer = await readFile(
      path.join(process.cwd(), "tests", "fixtures", "sample.doc"),
    );
    const result = await extractDocumentText({
      originalName: "brief.doc",
      buffer,
    });
    expect(result.text).toMatch(/Hello DOC requirement for CPQ/i);
  });

  it("rejects empty text documents", async () => {
    await expect(
      extractDocumentText({
        originalName: "empty.txt",
        buffer: txtBuffer("   \n\n  "),
      }),
    ).rejects.toMatchObject({ message: "The text document is empty", statusCode: 400 });
  });

  it("rejects corrupted PDF files", async () => {
    await expect(
      extractDocumentText({
        originalName: "bad.pdf",
        buffer: Buffer.from("%PDF-1.4\nnot a real pdf"),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects corrupted DOC files", async () => {
    await expect(
      extractDocumentText({
        originalName: "bad.doc",
        buffer: oleBuffer(),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("does not trust an unsupported binary disguised as txt", async () => {
    await expect(
      extractDocumentText({
        originalName: "image.txt",
        buffer: pngBuffer(),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
