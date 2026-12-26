// scripts/stylesheet-pins.ts
import { createHash } from "node:crypto";

export const stylesheetBaseline = "scripts/fixtures/sass-config-baseline.json";
export const releaseBaseline = "scripts/fixtures/sass-config-release-baseline.json";
export const combinedStylesheetPayloads = ["elements/styles.js", "styles.css"] as const;

export const stylesheetPayloadDigest = (text: string): string =>
  createHash("sha256").update(text.replace(/^\/\*! material v[^\n]*\*\/\n?/, "")).digest("hex");

/** Compare the packed inventory and the hashes checked on every pull request. */
export const defaultPayloadDrift = (
  payloads: Record<string, string>,
  pinned: Record<string, string>,
): string[] => {
  const drifted: string[] = [];
  for (const path of [...new Set([...Object.keys(pinned), ...Object.keys(payloads)])].sort()) {
    const actual = payloads[path];
    const expected = pinned[path];
    if (actual === expected) continue;
    if (combinedStylesheetPayloads.some(combined => combined === path) && (expected === undefined || actual !== undefined)) continue;
    drifted.push(actual === undefined ? `- ${path}` : expected === undefined ? `+ ${path}: ${actual}` : `~ ${path}: ${actual}`);
  }
  return drifted;
};

export const RELEASE_BASELINE_NO_CHANGES = "No release-owned stylesheet baseline values change.";
export const RELEASE_BASELINE_ABSENT_AT_BASE = "No release-owned stylesheet baseline exists at the base revision of this pull request.";
export const RELEASE_BASELINE_ABSENT_AT_HEAD = "No release-owned stylesheet baseline exists at the head revision of this pull request.";

/** One line per changed release-owned value: `~ key: published -> measured`. */
export function releaseBaselineDiff(measured: unknown, pinned: unknown): string[] {
  const lines: string[] = [];
  const walk = (left: unknown, right: unknown, prefix: string): void => {
    if (left !== null && typeof left === "object" && right !== null && typeof right === "object" &&
        !Array.isArray(left) && !Array.isArray(right)) {
      const a = left as Record<string, unknown>;
      const b = right as Record<string, unknown>;
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        walk(a[key], b[key], prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    if (left !== right) lines.push(`~ ${prefix}: ${JSON.stringify(right)} -> ${JSON.stringify(left)}`);
  };
  walk(measured, pinned, "");
  return lines;
}

/** The release PR body section for the diff, empty diff and missing base included. */
export function formatReleaseBaselinePrSection(
  changes: readonly string[],
  status: "compared" | "absent-base" | "absent-head" = "compared",
): string {
  const content = status === "absent-base" ? [RELEASE_BASELINE_ABSENT_AT_BASE]
    : status === "absent-head" ? [RELEASE_BASELINE_ABSENT_AT_HEAD]
    : changes.length === 0 ? [RELEASE_BASELINE_NO_CHANGES]
    : changes.map(line => `- \`${line}\``);
  return ["### Release-owned stylesheet baseline", "", ...content, ""].join("\n");
}
