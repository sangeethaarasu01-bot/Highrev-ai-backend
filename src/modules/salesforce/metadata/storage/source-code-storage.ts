import { createHash } from "node:crypto";
import { SalesforceApexSourceCode } from "../models/salesforce-apex-source-code.model.js";

export type SourceCodeStorage = {
  store(input: {
    workspaceId: string;
    snapshotId: string;
    componentType: "apex_class" | "apex_trigger" | "flow_version";
    salesforceId: string;
    content: string;
  }): Promise<{ reference: string; hash: string; length: number; stored: boolean }>;
  read(reference: string): Promise<string | null>;
};

function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function createMongoSourceCodeStorage(): SourceCodeStorage {
  return {
    async store(input) {
      const hash = hashContent(input.content);
      const length = input.content.length;
      const storageKey = `${input.componentType}:${input.snapshotId}:${input.salesforceId}`;

      if (length === 0) {
        return { reference: "", hash, length, stored: false };
      }

      const record = await SalesforceApexSourceCode.findOneAndUpdate(
        { storageKey },
        {
          workspaceId: input.workspaceId,
          snapshotId: input.snapshotId,
          componentType: input.componentType,
          salesforceId: input.salesforceId,
          storageKey,
          sha256: hash,
          byteLength: Buffer.byteLength(input.content, "utf8"),
          body: input.content,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      return {
        reference: `mongo:${record._id.toString()}`,
        hash,
        length,
        stored: true,
      };
    },

    async read(reference) {
      if (!reference.startsWith("mongo:")) {
        return null;
      }
      const id = reference.slice("mongo:".length);
      const record = await SalesforceApexSourceCode.findById(id).select("+body");
      return record?.body ?? null;
    },
  };
}