import { AppError } from "../../middleware/error-handler.js";

/**
 * Normalizes user-pasted org URLs (Lightning tabs, paths, missing scheme)
 * to https://{host} on a My Domain / login host suitable for post-OAuth checks.
 */
export function normalizeSalesforceInstanceUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return trimmed;
  }

  let withScheme = trimmed;
  if (!/^https?:\/\//i.test(withScheme)) {
    withScheme = `https://${withScheme}`;
  }

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new AppError("Enter a valid Salesforce organization URL", 400);
  }

  if (url.protocol !== "https:") {
    throw new AppError("Salesforce organization URL must use https://", 400);
  }

  let host = url.hostname.toLowerCase();

  if (host.endsWith(".lightning.force.com")) {
    host = host.replace(/\.lightning\.force\.com$/i, ".my.salesforce.com");
  } else if (host.endsWith(".my.salesforce.com")) {
    // already correct
  } else if (host.endsWith(".sandbox.my.salesforce.com")) {
    // sandbox my domain
  } else if (host === "login.salesforce.com" || host === "test.salesforce.com") {
    // allowed but uncommon for instance verification
  } else if (host.endsWith(".force.com")) {
    throw new AppError(
      "Paste your My Domain URL (…my.salesforce.com) from Setup → My Domain, not a Lightning or Experience Cloud URL.",
      400,
    );
  } else if (host.endsWith(".salesforce.com")) {
    // e.g. custom domains
  } else {
    throw new AppError("Enter a valid Salesforce My Domain URL", 400);
  }

  return `https://${host}`;
}

export function isSalesforceDeveloperEditionHost(host: string): boolean {
  const lower = host.toLowerCase();
  return lower.includes("dev-ed") || lower.includes("develop.my.salesforce.com");
}