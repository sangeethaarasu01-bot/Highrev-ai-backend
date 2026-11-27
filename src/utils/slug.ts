const SLUG_PATTERN = /[^a-z0-9]+/g;

export function slugifyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(SLUG_PATTERN, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function buildSlugCandidate(baseSlug: string, attempt: number): string {
  if (attempt === 0) {
    return baseSlug || "workspace";
  }
  return `${baseSlug || "workspace"}-${attempt}`;
}