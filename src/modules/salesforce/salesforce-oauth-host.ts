import type { SalesforceEnvironment } from "./salesforce-oauth-state.model.js";
import { AppError } from "../../middleware/error-handler.js";

/** Standard Salesforce OAuth hosts (recommended for authorize + token). */
export function salesforceOAuthLoginHost(
  environment: SalesforceEnvironment,
): string {
  return environment === "sandbox"
    ? "https://test.salesforce.com"
    : "https://login.salesforce.com";
}

/** OrgFarm / Developer Edition orgs often require OAuth on the My Domain host. */
export function shouldUseInstanceHostForOAuth(instanceUrl: string): boolean {
  try {
    const host = new URL(instanceUrl.trim()).hostname.toLowerCase();
    return (
      host.endsWith(".my.salesforce.com") &&
      (host.includes("dev-ed") ||
        host.includes(".develop.") ||
        host.includes("orgfarm"))
    );
  } catch {
    return false;
  }
}

export function resolveSalesforceOAuthHost(
  environment: SalesforceEnvironment,
  instanceUrl?: string,
): string {
  if (instanceUrl && shouldUseInstanceHostForOAuth(instanceUrl)) {
    return new URL(instanceUrl.trim()).origin;
  }
  return salesforceOAuthLoginHost(environment);
}

/** Infer sandbox vs production from a user-supplied org URL (best-effort). */
export function inferSalesforceEnvironmentFromInstanceUrl(
  instanceUrl: string,
): SalesforceEnvironment | null {
  try {
    const host = new URL(instanceUrl.trim()).hostname.toLowerCase();
    if (host === "test.salesforce.com") {
      return "sandbox";
    }
    if (
      (host.includes("sandbox") && !host.includes("dev-ed")) ||
      host.includes(".cs") ||
      host.endsWith("--sandbox.sandbox.my.salesforce.com")
    ) {
      return "sandbox";
    }
    if (
      host.endsWith(".salesforce.com") ||
      host.endsWith(".force.com") ||
      host === "login.salesforce.com"
    ) {
      return "production";
    }
    return null;
  } catch {
    return null;
  }
}

export function assertSalesforceEnvironmentMatchesInstanceUrl(
  environment: SalesforceEnvironment,
  instanceUrl: string,
): void {
  const inferred = inferSalesforceEnvironmentFromInstanceUrl(instanceUrl);
  if (inferred && inferred !== environment) {
    throw new AppError(
      `Environment is "${environment}" but the org URL looks like ${inferred}. Switch Environment Type or use the correct My Domain URL.`,
      400,
    );
  }
}