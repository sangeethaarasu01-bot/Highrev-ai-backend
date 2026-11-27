const SENSITIVE_KEY_PATTERN =
  /(password|token|secret|authorization|cookie|api[-_]?key|refresh|access|oauth|session)/i;

export function redactSensitiveValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return "[Redacted]";
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      typeof item === "object" && item !== null
        ? sanitizeMetadata(item as Record<string, unknown>)
        : item,
    );
  }

  if (typeof value === "object" && value !== null) {
    return sanitizeMetadata(value as Record<string, unknown>);
  }

  return value;
}

export function sanitizeMetadata(
  metadata: Record<string, unknown> = {},
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(metadata)) {
    sanitized[key] = redactSensitiveValue(key, value);
  }

  return sanitized;
}
