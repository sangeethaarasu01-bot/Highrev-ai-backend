const PLACEHOLDER_KEYS = new Set([
  "changeme",
  "replace-me",
  "your_api_key",
  "your-api-key",
  "your_actual_api_key",
]);

export function isConfiguredApiKey(value: string | undefined): boolean {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_KEYS.has(lower)) {
    return false;
  }
  if (lower.startsWith("your_") || lower.startsWith("your-")) {
    return false;
  }
  return true;
}

export function redactSecrets(
  message: string,
  secrets: Array<string | undefined>,
): string {
  let result = message;
  for (const secret of secrets) {
    const value = secret?.trim();
    if (!value || value.length < 8) {
      continue;
    }
    result = result.split(value).join("[redacted]");
  }
  return result;
}
