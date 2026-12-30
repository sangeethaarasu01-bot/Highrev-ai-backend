import { inventoryLookup } from "./salesforce-component-inventory.js";
import type {
  AcceptanceCriterionMapping,
  SalesforceComponentInventory,
  SalesforceComponentMapping,
  TechnicalDesignResult,
} from "./technical-design.types.js";

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function markProposed(
  component: SalesforceComponentMapping,
  reason: string,
  corrections: string[],
): SalesforceComponentMapping {
  corrections.push(reason);
  return {
    ...component,
    existence: "proposed",
    reusable: false,
  };
}

function markExisting(
  component: SalesforceComponentMapping,
  reason: string,
  corrections: string[],
): SalesforceComponentMapping {
  corrections.push(reason);
  return {
    ...component,
    existence: "existing",
    reusable: true,
  };
}

export function reconcileComponentMappings(
  components: SalesforceComponentMapping[],
  inventory: SalesforceComponentInventory,
): { components: SalesforceComponentMapping[]; corrections: string[] } {
  const lookup = inventoryLookup(inventory);
  const corrections: string[] = [];

  if (!lookup.hasAnyMetadata) {
    const adjusted = components.map((component) => {
      if (component.existence === "existing" || component.reusable) {
        return markProposed(
          component,
          `${component.apiName} was marked existing, but no Salesforce metadata snapshot was available so it was treated as proposed.`,
          corrections,
        );
      }
      return { ...component, existence: "proposed" as const, reusable: false };
    });
    return { components: adjusted, corrections };
  }

  const reconciled: SalesforceComponentMapping[] = components.map((component) => {
    switch (component.componentType) {
      case "standard_object":
      case "custom_object": {
        const existing = lookup.object(component.apiName);
        if (existing) {
          const expectedType: SalesforceComponentMapping["componentType"] = existing.custom
            ? "custom_object"
            : "standard_object";
          const next: SalesforceComponentMapping = {
            ...component,
            componentType: expectedType,
            existence: "existing",
            reusable: true,
          };
          if (component.existence !== "existing" || component.componentType !== expectedType) {
            corrections.push(
              `${component.apiName} exists in extracted metadata and was marked as reusable ${expectedType}.`,
            );
          }
          return next;
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `${component.apiName} is not in extracted object metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed" as const, reusable: false };
      }
      case "existing_field":
      case "new_field": {
        const exists = lookup.hasField(component.parentObjectApiName, component.apiName);
        if (exists) {
          const next: SalesforceComponentMapping = {
            ...component,
            componentType: "existing_field",
            existence: "existing",
            reusable: true,
          };
          if (component.componentType !== "existing_field" || component.existence !== "existing") {
            corrections.push(
              `${component.parentObjectApiName ?? "Unknown"}.${component.apiName} already exists and was marked reusable.`,
            );
          }
          return next;
        }
        if (component.componentType === "existing_field" || component.existence === "existing") {
          return {
            ...markProposed(
              component,
              `${component.parentObjectApiName ?? "Unknown"}.${component.apiName} is not in extracted field metadata, so it was marked as a proposed new field.`,
              corrections,
            ),
            componentType: "new_field",
          };
        }
        return {
          ...component,
          componentType: "new_field",
          existence: "proposed",
          reusable: false,
        };
      }
      case "apex_class": {
        if (lookup.hasApexClass(component.apiName)) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `Apex class ${component.apiName} exists in extracted metadata and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `Apex class ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "apex_trigger": {
        if (lookup.hasApexTrigger(component.apiName)) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `Apex trigger ${component.apiName} exists in extracted metadata and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `Apex trigger ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "record_triggered_flow":
      case "screen_flow": {
        const existing = lookup.flow(component.apiName);
        if (existing) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `Flow ${component.apiName} exists in extracted metadata and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `Flow ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "lwc": {
        if (lookup.hasLwc(component.apiName)) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `LWC ${component.apiName} exists in extracted metadata and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `LWC ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "validation_rule": {
        const exists = lookup.hasValidationRule(component.parentObjectApiName, component.apiName);
        if (exists) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `Validation rule ${component.apiName} exists and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `Validation rule ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "permission_set": {
        if (lookup.hasPermissionSet(component.apiName)) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `Permission set ${component.apiName} exists and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `Permission set ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "profile": {
        if (lookup.hasProfile(component.apiName)) {
          return component.existence === "existing"
            ? { ...component, reusable: true, existence: "existing" }
            : markExisting(
                component,
                `Profile ${component.apiName} exists and was marked reusable.`,
                corrections,
              );
        }
        if (component.existence === "existing" || component.reusable) {
          return markProposed(
            component,
            `Profile ${component.apiName} is not in extracted metadata, so it was marked proposed.`,
            corrections,
          );
        }
        return { ...component, existence: "proposed", reusable: false };
      }
      case "relationship": {
        if (component.existence === "existing" && !lookup.hasAnyMetadata) {
          return markProposed(
            component,
            `Relationship ${component.apiName} could not be confirmed from extracted metadata.`,
            corrections,
          );
        }
        return component;
      }
      default:
        return component;
    }
  });

  return { components: reconciled, corrections };
}

export function mapAcceptanceCriteria(
  storyCriteria: string[],
  mappings: AcceptanceCriterionMapping[],
): AcceptanceCriterionMapping[] {
  const used = new Set<number>();
  const result: AcceptanceCriterionMapping[] = [];

  for (const criterion of storyCriteria) {
    const index = mappings.findIndex(
      (item, position) =>
        !used.has(position) && normalize(item.criterion) === normalize(criterion),
    );
    if (index >= 0) {
      used.add(index);
      result.push(mappings[index]!);
      continue;
    }
    const fuzzy = mappings.findIndex(
      (item, position) =>
        !used.has(position) &&
        (normalize(item.criterion).includes(normalize(criterion)) ||
          normalize(criterion).includes(normalize(item.criterion))),
    );
    if (fuzzy >= 0) {
      used.add(fuzzy);
      result.push({ ...mappings[fuzzy]!, criterion });
      continue;
    }
    result.push({
      criterion,
      technicalImplementation: "Not mapped by the model.",
      validationApproach: "Requires analyst confirmation before implementation.",
      unmappedReason:
        "The model did not map this approved acceptance criterion; do not treat it as covered.",
    });
  }

  return result;
}

export function finalizeTechnicalDesignResult(
  result: TechnicalDesignResult,
  inventory: SalesforceComponentInventory,
  story: { storyId: string; title: string; description: string; acceptanceCriteria: string[] },
): TechnicalDesignResult {
  const reconciled = reconcileComponentMappings(result.components, inventory);
  const mappings = mapAcceptanceCriteria(story.acceptanceCriteria, result.acceptanceCriteriaMappings);
  const reusableComponents = reconciled.components
    .filter((item) => item.reusable && item.existence === "existing")
    .map((item) => item.apiName);

  const missingInformation = { ...result.missingInformation };
  if (!inventoryLookup(inventory).hasAnyMetadata) {
    const note =
      "No extracted Salesforce metadata was available; existing versus proposed components could not be confirmed.";
    if (!missingInformation.ambiguousRequirements.some((item) => item.includes("metadata"))) {
      missingInformation.ambiguousRequirements = [
        ...missingInformation.ambiguousRequirements,
        note,
      ];
    }
  }

  return {
    ...result,
    storyId: story.storyId,
    storyTitle: story.title,
    storyDescription: story.description,
    acceptanceCriteria: story.acceptanceCriteria,
    components: reconciled.components,
    reusableComponents,
    acceptanceCriteriaMappings: mappings,
    missingInformation,
    inventoryCorrections: [...result.inventoryCorrections, ...reconciled.corrections],
  };
}
