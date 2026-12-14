/** Allow only same-app relative paths (no protocol-relative or absolute URLs). */
export function sanitizeInternalRedirectPath(
  path: string | null | undefined,
): string | null {
  if (!path) {
    return null;
  }
  const trimmed = path.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }
  if (trimmed.length > 2048) {
    return null;
  }
  return trimmed;
}