// scripts/api-surface.ts
/**
 * The public API surface a backport must not change:
 *   - scripts/fixtures/root-exports.json
 *   - scripts/fixtures/component-exports.json
 *   - scripts/fixtures/type-shapes.json
 *   - the `exports` map in package.json
 *
 * Shared by the api-surface CI check and the backport command so both apply
 * the same rule.
 */
export const API_SURFACE_FIXTURE_FILES = [
  "scripts/fixtures/root-exports.json",
  "scripts/fixtures/component-exports.json",
  "scripts/fixtures/type-shapes.json",
] as const;

export const API_SURFACE_PACKAGE_FIELD = "package.json exports";

function canonical(value: unknown): string {
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** True when package.json's `exports` map differs between the two revisions. */
export function packageExportsChanged(basePackageJson: string, headPackageJson: string): boolean {
  const read = (text: string): unknown => {
    const parsed = JSON.parse(text) as { exports?: unknown };
    return parsed.exports;
  };
  return canonical(read(basePackageJson)) !== canonical(read(headPackageJson));
}

/** The surface entries a pull request changed, in a stable order. */
export function apiSurfaceChanges(
  changedFiles: readonly string[],
  basePackageJson: string,
  headPackageJson: string,
): string[] {
  const changed = new Set(changedFiles);
  const entries: string[] = API_SURFACE_FIXTURE_FILES.filter((file) => changed.has(file));
  if (packageExportsChanged(basePackageJson, headPackageJson)) entries.push(API_SURFACE_PACKAGE_FIELD);
  return entries;
}

export function apiSurfaceFailureMessage(changed: readonly string[]): string {
  return `Public API surface changed on a backport pull request: ${changed.join(", ")}`;
}

/** A status description (at most 140 characters) naming every changed surface file. */
export function apiSurfaceStatusDescription(changed: readonly string[]): string {
  const text = changed.join(", ");
  return text.length <= 140 ? text : `${text.slice(0, 137)}...`;
}
