import { describe, expect, it } from "vitest";
import { emptySalesforceComponentInventory } from "../src/modules/project-analysis/salesforce-component-inventory.js";
import type { TechnicalDesignResult } from "../src/modules/project-analysis/technical-design.types.js";
import {
  classifyComponentAction,
  getCriticalDependencyBlockers,
} from "../src/modules/code-generation/generation-eligibility.js";

function result(overrides?: Partial<TechnicalDesignResult>): TechnicalDesignResult {
  return {
    storyId: "US-001",
    storyTitle: "Quote",
    storyDescription: "Quote",
    acceptanceCriteria: ["Create a quote"],
    components: [
      {
        componentType: "new_field",
        apiName: "Billing_Frequency__c",
        parentObjectApiName: "MissingObj__c",
        existence: "proposed",
        reusable: false,
        rationale: "Store frequency",
      },
    ],
    reusableComponents: [],
    implementationApproach: {
      summary: "s",
      whatNeedsToBeImplemented: "s",
      componentsInvolved: [],
      whyEachComponentIsRequired: [],
      dependencies: [],
      executionSequence: [],
      technicalConsiderations: [],
      securityConsiderations: [],
      governorLimitConsiderations: [],
      potentialRisks: [],
    },
    acceptanceCriteriaMappings: [
      {
        criterion: "Create a quote",
        technicalImplementation: "Use Quote",
        validationApproach: "Create a quote",
      },
    ],
    missingInformation: {
      missingSalesforceFields: [],
      unclearBusinessRules: [],
      missingPermissions: [],
      unclearAutomationConditions: [],
      ambiguousRequirements: [],
    },
    assumptions: [],
    inventoryCorrections: [],
    ...overrides,
  };
}

describe("code generation eligibility", () => {
  it("blocks new fields whose parent object is missing", () => {
    const blockers = getCriticalDependencyBlockers(result(), emptySalesforceComponentInventory());
    expect(blockers[0]).toMatch(/MissingObj__c/);
  });

  it("reuses existing Apex instead of creating a replacement", () => {
    const inventory = emptySalesforceComponentInventory();
    inventory.apexClasses = [{ name: "QuoteCpqService" }];
    expect(
      classifyComponentAction(
        {
          componentType: "apex_class",
          apiName: "QuoteCpqService",
          existence: "existing",
          reusable: true,
          rationale: "Already in org",
        },
        inventory,
      ),
    ).toBe("reuse");
  });
});
