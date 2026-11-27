import type { Logger } from "pino";
import { getRegisteredModels, type RegisteredModel } from "./index-registry.js";

export type IndexDefinition = {
  name: string;
  key: Record<string, number | string>;
  unique?: boolean;
  expireAfterSeconds?: number;
};

export type IndexInspectionResult = {
  model: string;
  expected: IndexDefinition[];
  existing: IndexDefinition[];
  missing: IndexDefinition[];
  unexpected: IndexDefinition[];
};

function normalizeIndexes(
  indexes: Array<{
    name: string;
    key: Record<string, number | string>;
    unique?: boolean;
    expireAfterSeconds?: number;
  }>,
): IndexDefinition[] {
  return indexes
    .filter((index) => index.name !== "_id_")
    .map((index) => ({
      name: index.name,
      key: index.key,
      unique: index.unique,
      expireAfterSeconds: index.expireAfterSeconds,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function inspectModelIndexes(
  model: RegisteredModel,
): Promise<IndexInspectionResult> {
  const expected = normalizeIndexes(
    model.schema.indexes().map(([fields, options]) => {
      const unique =
        typeof options?.unique === "boolean" ? options.unique : undefined;

      return {
        name:
          typeof options?.name === "string"
            ? options.name
            : Object.keys(fields).join("_"),
        key: fields as Record<string, number | string>,
        unique,
        expireAfterSeconds: options?.expireAfterSeconds,
      };
    }),
  );

  const existing = normalizeIndexes(
    (await model.collection.indexes())
      .filter(
        (index): index is typeof index & { name: string; key: Record<string, number | string> } =>
          typeof index.name === "string" && !!index.key,
      )
      .map((index) => ({
        name: index.name,
        key: index.key,
        unique: index.unique === true ? true : undefined,
        expireAfterSeconds: index.expireAfterSeconds,
      })),
  );

  const expectedByName = new Map(expected.map((item) => [item.name, item]));
  const existingByName = new Map(existing.map((item) => [item.name, item]));

  const missing = expected.filter((item) => !existingByName.has(item.name));
  const unexpected = existing.filter((item) => !expectedByName.has(item.name));

  return {
    model: model.modelName,
    expected,
    existing,
    missing,
    unexpected,
  };
}

export async function ensureRegisteredIndexes(logger: Logger): Promise<void> {
  const models = getRegisteredModels();

  for (const model of models) {
    await model.createIndexes();
    const inspection = await inspectModelIndexes(model);
    if (inspection.missing.length > 0) {
      logger.warn(
        {
          model: inspection.model,
          missing: inspection.missing.map((item) => item.name),
        },
        "Indexes missing after createIndexes",
      );
    }
    if (inspection.unexpected.length > 0) {
      logger.info(
        {
          model: inspection.model,
          unexpected: inspection.unexpected.map((item) => item.name),
        },
        "Unexpected indexes present; no indexes were dropped",
      );
    }
  }
}