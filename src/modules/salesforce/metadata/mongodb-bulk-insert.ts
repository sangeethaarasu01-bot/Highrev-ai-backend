// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BulkInsertModel = { insertMany(docs: any[], options: { ordered: boolean }): Promise<unknown[]> };

export type BulkInsertResult = {
  inserted: number;
  duplicateKey: number;
  otherErrors: number;
};

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = (error as { code?: number }).code;
  return code === 11000 || code === 11001;
}

export async function bulkInsertInBatches(
  model: BulkInsertModel,
  docs: Record<string, unknown>[],
  batchSize: number,
): Promise<BulkInsertResult> {
  const result: BulkInsertResult = {
    inserted: 0,
    duplicateKey: 0,
    otherErrors: 0,
  };

  if (docs.length === 0) {
    return result;
  }

  for (let offset = 0; offset < docs.length; offset += batchSize) {
    const chunk = docs.slice(offset, offset + batchSize);
    try {
      const inserted = await model.insertMany(chunk, { ordered: false });
      result.inserted += inserted.length;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "insertedDocs" in error &&
        Array.isArray((error as { insertedDocs?: unknown[] }).insertedDocs)
      ) {
        result.inserted += (error as { insertedDocs: unknown[] }).insertedDocs.length;
      }
      const writeErrors =
        error && typeof error === "object" && "writeErrors" in error
          ? ((error as { writeErrors?: Array<{ code?: number }> }).writeErrors ?? [])
          : [];
      for (const writeError of writeErrors) {
        if (isDuplicateKeyError(writeError)) {
          result.duplicateKey += 1;
        } else {
          result.otherErrors += 1;
        }
      }
      if (writeErrors.length === 0 && !isDuplicateKeyError(error)) {
        result.otherErrors += chunk.length;
        throw error;
      }
    }
  }

  return result;
}