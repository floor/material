// scripts/stylesheet-pins.ts
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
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

const packedBuildInputFiles = new Set([
  "package.json",
  "bun.lock",
  "tsconfig.json",
  "scripts/build.ts",
  "scripts/style-manifest.ts",
  "scripts/package-styles.ts",
  "scripts/package-stage.ts",
  "scripts/optional-style-profiles.ts",
  "scripts/button-style-profile.ts",
]);

const relativeImport = /(?:from\s+|import\s*\(\s*)["'](\.[^"']+)["']/g;
const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const resolveLoadedScript = (fromPath: string, specifier: string): string | null => {
  const base = posix.normalize(posix.join(posix.dirname(fromPath), specifier));
  for (const candidate of [base, `${base}.ts`, `${base}.js`, posix.join(base, "index.ts")]) {
    const full = join(repositoryRoot, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return null;
};

/** Scripts `scripts/build.ts` loads, including nested script imports. */
export const scriptsLoadedByBuild = (): Set<string> => {
  const loaded = new Set<string>(["scripts/build.ts"]);
  const queue = ["scripts/build.ts"];
  while (queue.length) {
    const file = queue.pop()!;
    const full = join(repositoryRoot, file);
    if (!existsSync(full)) continue;
    for (const match of readFileSync(full, "utf8").matchAll(relativeImport)) {
      const resolved = resolveLoadedScript(file, match[1]);
      if (!resolved || loaded.has(resolved) || !resolved.startsWith("scripts/")) continue;
      loaded.add(resolved);
      queue.push(resolved);
    }
  }
  return loaded;
};

const loadedBuildScripts = scriptsLoadedByBuild();

/** Paths whose change can move a packed JS or CSS payload. */
export const payloadBuildInputsChanged = (paths: readonly string[]): boolean =>
  paths.some(path =>
    path.startsWith("src/") ||
    path.startsWith("scripts/build-") ||
    packedBuildInputFiles.has(path) ||
    loadedBuildScripts.has(path));

export const packedPreviewPayloadSkipLine =
  "Payload comparison skipped: the packed preview has no base build; the full CI of that commit compared the payloads.";

/** Skip only the payload comparison for a packed preview that has no base build. */
export const skipPayloadComparisonForPackedPreview = (env: Record<string, string | undefined>): boolean =>
  Boolean(env.MTRL_PACKAGE_TARBALL) && !env.MTRL_SIZE_BASE;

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

/** Paths that differ between baseSha and the current index and working tree. */
export const changedPathsSinceBase = async (baseSha: string, cwd = "."): Promise<string[]> => {
  const proc = Bun.spawn(["git", "-C", cwd, "diff", "--name-only", baseSha], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`Could not read changed paths since ${baseSha}: ${stderr.trim() || `git exited ${code}`}`);
  }
  return stdout.split(/\r?\n/).filter(Boolean);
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
