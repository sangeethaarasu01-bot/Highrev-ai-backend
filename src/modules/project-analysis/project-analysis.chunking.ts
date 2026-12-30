import { AppError } from "../../middleware/error-handler.js";

export function splitTextForContext(
  text: string,
  maxChars: number,
): string[] {
  const normalized = text.trim();
  if (!normalized) {
    return [];
  }
  if (normalized.length <= maxChars) {
    return [normalized];
  }

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = "";
    }
  };

  for (const paragraph of paragraphs) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    pushCurrent();
    if (paragraph.length <= maxChars) {
      current = paragraph;
      continue;
    }
    for (let offset = 0; offset < paragraph.length; offset += maxChars) {
      chunks.push(paragraph.slice(offset, offset + maxChars));
    }
  }
  pushCurrent();
  return chunks;
}

export function assertChunkBudget(
  chunkCount: number,
  maxChunks: number,
): void {
  if (chunkCount > maxChunks) {
    throw new AppError(
      `Project documents exceed the analysis context budget (${chunkCount} chunks, max ${maxChunks}). Reduce document size or split the project.`,
      400,
    );
  }
}
