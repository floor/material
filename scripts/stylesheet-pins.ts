// scripts/stylesheet-pins.ts
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { compatFiles } from "./build-compat";
import { optionalStyleFiles } from "./optional-style-profiles";

export const stylesheetBaseline = "scripts/fixtures/sass-config-baseline.json";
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
    if (actual !== undefined && expected !== undefined &&
      combinedStylesheetPayloads.some(combined => combined === path)) continue;
    drifted.push(actual === undefined ? `- ${path}` : expected === undefined ? `+ ${path}: ${actual}` : `~ ${path}: ${actual}`);
  }
  return drifted;
};

const buildInputFiles = new Set([
  "package.json",
  "bun.lock",
  "scripts/build.ts",
  "scripts/style-manifest.ts",
  "scripts/package-styles.ts",
  "scripts/package-stage.ts",
  "scripts/optional-style-profiles.ts",
  "scripts/button-style-profile.ts",
]);

/** Paths whose change can move a packed JS or CSS payload. */
export const payloadBuildInputsChanged = (paths: readonly string[]): boolean =>
  paths.some(path =>
    path.startsWith("src/") ||
    path.startsWith("scripts/build-") ||
    buildInputFiles.has(path));

export interface PayloadComparison {
  ok: boolean;
  changed: string[];
  added: string[];
  removed: string[];
  summary: string;
  reason?: string;
}

const incomplete = (payloads: Record<string, string> | null): boolean =>
  payloads !== null && Object.keys(payloads).length === 0;

/**
 * Compare the head payload hashes with the base build. A moved file is listed
 * for the reviewer. The comparison is red when a build is missing or
 * incomplete, or when payloads moved and no build input changed.
 */
export const comparePayloadsWithBase = ({
  head,
  base,
  changedPaths,
}: {
  head: Record<string, string> | null;
  base: Record<string, string> | null;
  changedPaths: readonly string[];
}): PayloadComparison => {
  if (head === null || base === null) {
    return {
      ok: false, changed: [], added: [], removed: [], summary: "",
      reason: "the payload build is missing",
    };
  }
  if (incomplete(head) || incomplete(base)) {
    return {
      ok: false, changed: [], added: [], removed: [], summary: "",
      reason: "the payload build is incomplete",
    };
  }
  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const path of [...new Set([...Object.keys(head), ...Object.keys(base)])].sort()) {
    const now = head[path];
    const was = base[path];
    if (now === was) continue;
    if (now === undefined) removed.push(path);
    else if (was === undefined) added.push(path);
    else changed.push(path);
  }
  const lines = [
    ...changed.map(path => `~ ${path}`),
    ...added.map(path => `+ ${path}`),
    ...removed.map(path => `- ${path}`),
  ];
  const summary = lines.length
    ? `Payload hashes compared with the base build:\n${lines.join("\n")}`
    : "Payload hashes match the base build.";
  const moved = changed.length + added.length + removed.length > 0;
  if (moved && !payloadBuildInputsChanged(changedPaths)) {
    return {
      ok: false, changed, added, removed, summary,
      reason: "payload hashes changed and no build input changed",
    };
  }
  return { ok: true, changed, added, removed, summary };
};

/** Hash every default JS and CSS file in a build, or null when dist is missing. */
export const hashDistPayloads = async (dist: string): Promise<Record<string, string> | null> => {
  const optional = new Set<string>([...optionalStyleFiles, ...compatFiles]);
  const payloads: Record<string, string> = {};
  const walk = async (relative = ""): Promise<void> => {
    for (const entry of await readdir(join(dist, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path);
      else if (/\.(?:js|css)$/.test(path) && !optional.has(path)) {
        payloads[path] = stylesheetPayloadDigest(await readFile(join(dist, path), "utf8"));
      }
    }
  };
  try {
    await walk();
    return payloads;
  } catch {
    return null;
  }
};
