import { AppError } from "../../middleware/error-handler.js";
import { inventoryLookup } from "../project-analysis/salesforce-component-inventory.js";
import type {
  SalesforceComponentInventory,
  SalesforceComponentMapping,
  TechnicalDesignResult,
} from "../project-analysis/technical-design.types.js";
import type { ArtifactAction } from "./code-generation.types.js";

export function getCriticalDependencyBlockers(
  result: TechnicalDesignResult,
  inventory: SalesforceComponentInventory,
): string[] {
  const blockers: string[] = [];
  const lookup = inventoryLookup(inventory);
  const mapped = result.acceptanceCriteriaMappings ?? [];
  if (
    result.acceptanceCriteria.length > 0 &&
    mapped.length > 0 &&
    mapped.every((item) => Boolean(item.unmappedReason))
  ) {
    blockers.push("All acceptance criteria are unmapped, so implementation cannot start.");
  }

  for (const component of result.components) {
    if (component.componentType !== "new_field" || !component.parentObjectApiName) {
      continue;
    }
    const parentInDesign = result.components.some(
      (item) =>
        item.apiName.toLowerCase() === component.parentObjectApiName!.toLowerCase() &&
        (item.componentType === "custom_object" || item.componentType === "standard_object"),
    );
    if (!parentInDesign && !lookup.object(component.parentObjectApiName)) {
      blockers.push(
        `Field ${component.apiName} depends on object ${component.parentObjectApiName}, which is not in the approved design or extracted metadata.`,
      );
    }
  }

  return blockers;
}

export function assertApprovedDesignStatus(status: string): void {
  if (status === "draft" || status === "rejected") {
    throw new AppError("Only approved technical designs can enter code generation", 400);
  }
  if (status !== "approved") {
    throw new AppError("Only approved technical designs can enter code generation", 400);
  }
}

export function classifyComponentAction(
  component: SalesforceComponentMapping,
  inventory: SalesforceComponentInventory,
): ArtifactAction {
  const lookup = inventoryLookup(inventory);
  const exists =
    component.componentType === "apex_class"
      ? lookup.hasApexClass(component.apiName)
      : component.componentType === "apex_trigger"
        ? lookup.hasApexTrigger(component.apiName)
        : component.componentType === "lwc"
          ? lookup.hasLwc(component.apiName)
          : component.componentType === "record_triggered_flow" ||
              component.componentType === "screen_flow"
            ? Boolean(lookup.flow(component.apiName))
            : component.componentType === "custom_object" ||
                component.componentType === "standard_object"
              ? Boolean(lookup.object(component.apiName))
              : component.componentType === "existing_field" || component.componentType === "new_field"
                ? lookup.hasField(component.parentObjectApiName, component.apiName)
                : component.componentType === "validation_rule"
                  ? lookup.hasValidationRule(component.parentObjectApiName, component.apiName)
                  : component.componentType === "permission_set"
                    ? lookup.hasPermissionSet(component.apiName)
                    : false;

  if (exists) {
    return component.reusable || component.existence === "existing" ? "reuse" : "propose_change";
  }
  return "create";
}

export function componentsForCategory(
  result: TechnicalDesignResult,
  category: "apex" | "lwc" | "flow" | "metadata",
): SalesforceComponentMapping[] {
  return result.components.filter((component) => {
    if (category === "apex") {
      return (
        component.componentType === "apex_class" || component.componentType === "apex_trigger"
      );
    }
    if (category === "lwc") {
      return component.componentType === "lwc";
    }
    if (category === "flow") {
      return (
        component.componentType === "record_triggered_flow" ||
        component.componentType === "screen_flow"
      );
    }
    return (
      component.componentType === "custom_object" ||
      component.componentType === "new_field" ||
      component.componentType === "validation_rule" ||
      component.componentType === "permission_set"
    );
  });
}
