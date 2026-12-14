import { describe, expect, it, vi } from "vitest";
import {
  buildFlowDefinitionEntityIdMap,
  flowDefinitionStorageKey,
  isSalesforceRecordId,
  mergeRestQueryNextUrl,
  resolveFlowDefinitionEntityId,
  sanitizeFlowDefinitionRecord,
} from "../src/modules/salesforce/metadata/flow-extraction.logic.js";
import { resolveFlowExtractionStatus } from "../src/modules/salesforce/metadata/extraction-status.logic.js";
import { createEmptyExtractionCoverage } from "../src/modules/salesforce/metadata/extraction-coverage.types.js";
import { bulkInsertInBatches } from "../src/modules/salesforce/metadata/mongodb-bulk-insert.js";
import {
  buildFlowDefinitionViewSelectFields,
  buildPermissionSetSelectFields,
} from "../src/modules/salesforce/metadata/salesforce-describe-fields.js";

describe("flow extraction reliability helpers", () => {
  it("sanitizes managed-package flow identifiers up to schema limits", () => {
    const longName = `Pkg__${"VeryLongFlowName_".repeat(8)}End`;
    const sanitized = sanitizeFlowDefinitionRecord({
      DurableId: longName,
      ApiName: longName,
      Label: longName,
      ProcessType: "AutoLaunchedFlow",
      IsActive: true,
    });
    expect(sanitized.salesforceFlowDefinitionId.length).toBeLessThanOrEqual(255);
    expect(sanitized.label.length).toBeLessThanOrEqual(255);
  });

  it("resolves tooling definition ids without using durable ids as entity ids", () => {
    const map = buildFlowDefinitionEntityIdMap([
      {
        Id: "300ENTITY000001",
        DeveloperName: "Managed_Flow",
        NamespacePrefix: "pkg",
      },
    ]);
    const entityId = resolveFlowDefinitionEntityId(
      {
        DurableId: "pkg__Managed_Flow",
        ApiName: "Managed_Flow",
        NamespacePrefix: "pkg",
        Label: "Managed Flow",
        ProcessType: "AutoLaunchedFlow",
        IsActive: true,
      },
      map,
    );
    expect(entityId).toBe("300ENTITY000001");
    expect(entityId).not.toBe("pkg__Managed_Flow");
  });

  it("deduplicates flow storage keys for duplicate durable ids", () => {
    const key = flowDefinitionStorageKey({
      DurableId: "dup",
      ApiName: "Dup",
      Label: "Dup",
      ProcessType: "Flow",
      IsActive: true,
    });
    expect(key).toBe("dup");
  });

  it("distinguishes Salesforce record ids from durable flow version ids", () => {
    expect(isSalesforceRecordId("301XX0000004DGW")).toBe(true);
    expect(isSalesforceRecordId("SvcCopilotTmpl__CheckRepAvailability")).toBe(false);
  });

  it("merges REST pagination URLs against instance root", () => {
    expect(
      mergeRestQueryNextUrl(
        "https://example.my.salesforce.com",
        "/services/data/v59.0/query/01gXX",
      ),
    ).toBe("https://example.my.salesforce.com/services/data/v59.0/query/01gXX");
  });

  it("marks missing version availability separately from hard failures", () => {
    const coverage = createEmptyExtractionCoverage();
    coverage.discovered = 117;
    coverage.persisted = 117;
    coverage.unavailable = 100;
    const status = resolveFlowExtractionStatus({
      coverage,
      persistedDefinitionCount: 117,
      versionApiFailures: 0,
      versionPersistFailures: 0,
    });
    expect(status).toBe("completed");
  });

  it("flags partial status when discovered headers are not persisted", () => {
    const coverage = createEmptyExtractionCoverage();
    coverage.discovered = 117;
    coverage.persisted = 20;
    const status = resolveFlowExtractionStatus({
      coverage,
      persistedDefinitionCount: 20,
      versionApiFailures: 0,
      versionPersistFailures: 0,
    });
    expect(status).toBe("failed_partial");
  });
});

describe("dynamic Salesforce field selection", () => {
  it("omits invalid permission set fields for the org", () => {
    const available = new Set(["Id", "Name", "Label", "PermissionsViewAllData"]);
    const select = buildPermissionSetSelectFields(available);
    expect(select).toContain("PermissionsViewAllData");
    expect(select).not.toContain("LegacyCustomField");
  });

  it("filters unavailable FlowDefinitionView fields", () => {
    const available = new Set([
      "DurableId",
      "ApiName",
      "Label",
      "ProcessType",
      "IsActive",
    ]);
    const select = buildFlowDefinitionViewSelectFields(available);
    expect(select).toContain("DurableId");
    expect(select).not.toContain("TriggerType");
  });
});

describe("mongodb bulk insert partial failures", () => {
  it("counts duplicate key write errors without aborting the batch", async () => {
    const duplicateError = {
      code: 11000,
      insertedDocs: [{ snapshotId: "s1", externalId: "new" }],
      writeErrors: [{ code: 11000 }, { code: 11000 }],
    };
    const model = {
      insertMany: vi
        .fn()
        .mockRejectedValueOnce(duplicateError)
        .mockResolvedValueOnce([{ snapshotId: "s1", externalId: "ok" }]),
    };
    const result = await bulkInsertInBatches(
      model,
      [
        { snapshotId: "s1", externalId: "dup-a" },
        { snapshotId: "s1", externalId: "dup-b" },
      ],
      50,
    );
    expect(result.inserted).toBe(1);
    expect(result.duplicateKey).toBe(2);
    expect(result.otherErrors).toBe(0);
  });
});