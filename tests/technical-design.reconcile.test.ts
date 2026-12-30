import { describe, expect, it } from "vitest";
import { emptySalesforceComponentInventory } from "../src/modules/project-analysis/salesforce-component-inventory.js";
import {
  finalizeTechnicalDesignResult,
  reconcileComponentMappings,
} from "../src/modules/project-analysis/technical-design.reconcile.js";
import type {
  SalesforceComponentInventory,
  TechnicalDesignResult,
} from "../src/modules/project-analysis/technical-design.types.js";

function sampleResult(
  overrides?: Partial<TechnicalDesignResult>,
): TechnicalDesignResult {
  return {
    storyId: "US-001",
    storyTitle: "Create a subscription quote",
    storyDescription: "Allow sales reps to create a CPQ subscription quote.",
    acceptanceCriteria: [
      "A sales rep can start a quote from a subscription product.",
      "The quote stores the selected billing frequency.",
    ],
    components: [
      {
        componentType: "standard_object",
        apiName: "Quote",
        existence: "existing",
        reusable: true,
        rationale: "Quote is used for CPQ.",
      },
      {
        componentType: "custom_object",
        apiName: "FakeObj__c",
        existence: "existing",
        reusable: true,
        rationale: "Incorrectly claimed as existing.",
      },
      {
        componentType: "new_field",
        apiName: "BillingFrequency__c",
        parentObjectApiName: "Quote",
        existence: "proposed",
        reusable: false,
        rationale: "Needed for billing frequency.",
      },
      {
        componentType: "new_field",
        apiName: "NewDiscountField__c",
        parentObjectApiName: "Quote",
        existence: "proposed",
        reusable: false,
        rationale: "Needed for discount.",
      },
    ],
    reusableComponents: ["Quote", "FakeObj__c"],
    implementationApproach: {
      summary: "Configure Quote for subscription billing.",
      whatNeedsToBeImplemented: "Reuse Quote and add a discount field.",
      componentsInvolved: ["Quote"],
      whyEachComponentIsRequired: ["Quote stores the quote header."],
      dependencies: ["CPQ package"],
      executionSequence: ["Confirm Quote", "Add field"],
      technicalConsiderations: ["Use CPQ quote model."],
      securityConsiderations: ["Limit edit access to sales."],
      governorLimitConsiderations: ["Avoid row-by-row quote updates."],
      potentialRisks: ["Billing frequency is not fully specified."],
    },
    acceptanceCriteriaMappings: [
      {
        criterion: "A sales rep can start a quote from a subscription product.",
        technicalImplementation: "Reuse Quote create flow for sales users.",
        validationApproach: "Create a quote as a sales rep from a subscription product.",
      },
    ],
    missingInformation: {
      missingSalesforceFields: [],
      unclearBusinessRules: [],
      missingPermissions: [],
      unclearAutomationConditions: [],
      ambiguousRequirements: [],
    },
    assumptions: ["CPQ is licensed."],
    inventoryCorrections: [],
    ...overrides,
  };
}

function inventoryWithQuote(): SalesforceComponentInventory {
  const empty = emptySalesforceComponentInventory();
  return {
    ...empty,
    coverageGaps: [],
    snapshotRefs: [
      {
        snapshotKind: "object_metadata",
        snapshotId: "000000000000000000000001" as never,
        version: 1,
        status: "completed",
      },
    ],
    objects: [{ apiName: "Quote", label: "Quote", custom: false }],
    fields: [
      {
        objectApiName: "Quote",
        apiName: "BillingFrequency__c",
        dataType: "string",
        required: false,
      },
    ],
  };
}

describe("technical design reuse reconciliation", () => {
  it("corrects false existing claims and detects reusable fields", () => {
    const { components, corrections } = reconcileComponentMappings(
      sampleResult().components,
      inventoryWithQuote(),
    );
    const quote = components.find((item) => item.apiName === "Quote");
    const fake = components.find((item) => item.apiName === "FakeObj__c");
    const billing = components.find((item) => item.apiName === "BillingFrequency__c");
    const discount = components.find((item) => item.apiName === "NewDiscountField__c");

    expect(quote?.existence).toBe("existing");
    expect(quote?.reusable).toBe(true);
    expect(fake?.existence).toBe("proposed");
    expect(fake?.reusable).toBe(false);
    expect(billing?.componentType).toBe("existing_field");
    expect(billing?.existence).toBe("existing");
    expect(discount?.componentType).toBe("new_field");
    expect(discount?.existence).toBe("proposed");
    expect(corrections.join(" ")).toMatch(/FakeObj__c/);
    expect(corrections.join(" ")).toMatch(/BillingFrequency__c/);
  });

  it("does not treat components as existing when metadata is missing", () => {
    const { components } = reconcileComponentMappings(
      sampleResult().components,
      emptySalesforceComponentInventory(),
    );
    expect(components.every((item) => item.existence === "proposed")).toBe(true);
  });

  it("maps every story acceptance criterion, including unmapped ones", () => {
    const result = finalizeTechnicalDesignResult(
      sampleResult(),
      inventoryWithQuote(),
      {
        storyId: "US-001",
        title: "Create a subscription quote",
        description: "Allow sales reps to create a CPQ subscription quote.",
        acceptanceCriteria: [
          "A sales rep can start a quote from a subscription product.",
          "The quote stores the selected billing frequency.",
        ],
      },
    );
    expect(result.acceptanceCriteriaMappings).toHaveLength(2);
    expect(result.acceptanceCriteriaMappings[1]?.unmappedReason).toMatch(/did not map/i);
    expect(result.reusableComponents).toContain("Quote");
    expect(result.reusableComponents).toContain("BillingFrequency__c");
    expect(result.reusableComponents).not.toContain("FakeObj__c");
  });
});
