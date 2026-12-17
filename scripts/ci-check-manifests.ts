// scripts/ci-check-manifests.ts
//
// Per-component check manifests for the fast tier. Each
// scripts/ci-checks/<component>.json lists the checks that cover the component
// (the COVERS map, inverted) or marks it as having no check of its own
// (NO_CHECK_OF_ITS_OWN). scripts/ci-checks.ts merges them at read time, so two
// pull requests touching different components edit different files.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface CheckManifest {
  /** Checks covering this component. */
  checks: readonly string[];
  /** True when the component has no browser check of its own. */
  noCheckOfItsOwn?: boolean;
}

export interface MergedCheckManifests {
  /** Check name to the components it covers, each list sorted. */
  covers: Record<string, string[]>;
  /** Components with no browser check of their own, sorted. */
  noCheckOfItsOwn: string[];
}

const DIR = join("scripts", "ci-checks");
const KEYS = new Set(["checks", "noCheckOfItsOwn"]);

export function parseCheckManifest(file: string, data: unknown): CheckManifest {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`${file}: a check manifest is a JSON object`);
  }
  const record = data as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!KEYS.has(key)) throw new Error(`${file}: unknown key ${key}`);
  }
  const checks = record.checks;
  if (!Array.isArray(checks) || !checks.every((check): check is string => typeof check === "string" && check.trim().length > 0)) {
    throw new Error(`${file}: checks must be an array of check names`);
  }
  const seen = new Set<string>();
  for (const check of checks) {
    if (seen.has(check)) throw new Error(`${file}: duplicate check ${check}`);
    seen.add(check);
  }
  const flag = record.noCheckOfItsOwn;
  if (flag !== undefined && typeof flag !== "boolean") {
    throw new Error(`${file}: noCheckOfItsOwn must be a boolean`);
  }
  const noCheck = flag as boolean | undefined;
  if (noCheck === true && checks.length > 0) {
    throw new Error(`${file}: a component with no check of its own must not list checks`);
  }
  return noCheck === undefined ? { checks: [...checks].sort() } : { checks: [...checks].sort(), noCheckOfItsOwn: noCheck };
}

/** Checks named in a manifest that are not commands of the matrix. */
export function unknownManifestChecks(
  manifests: ReadonlyMap<string, CheckManifest>,
  known: ReadonlySet<string>,
): string[] {
  const unknown: string[] = [];
  for (const component of [...manifests.keys()].sort()) {
    for (const check of manifests.get(component)!.checks) {
      if (!known.has(check)) unknown.push(`${component}: ${check}`);
    }
  }
  return unknown;
}

/** Components with no manifest, and manifests that neither cover a check nor declare noCheckOfItsOwn. */
export function manifestPlacementFailures(
  components: ReadonlySet<string>,
  manifests: ReadonlyMap<string, CheckManifest>,
): string[] {
  const failures: string[] = [];
  for (const component of [...components].sort()) {
    if (!manifests.has(component)) failures.push(`${component}: no manifest scripts/ci-checks/${component}.json`);
  }
  for (const component of [...manifests.keys()].sort()) {
    const manifest = manifests.get(component)!;
    if (manifest.checks.length === 0 && !manifest.noCheckOfItsOwn) {
      failures.push(`${component}: lists no checks and is not marked noCheckOfItsOwn`);
    }
  }
  return failures;
}

/** Merge the manifests into COVERS and NO_CHECK_OF_ITS_OWN. */
export function mergeCheckManifests(manifests: ReadonlyMap<string, CheckManifest>): MergedCheckManifests {
  const covers: Record<string, string[]> = {};
  const noCheckOfItsOwn: string[] = [];
  for (const component of [...manifests.keys()].sort()) {
    const manifest = manifests.get(component)!;
    if (manifest.noCheckOfItsOwn) noCheckOfItsOwn.push(component);
    for (const check of manifest.checks) {
      (covers[check] ??= []).push(component);
    }
  }
  return { covers, noCheckOfItsOwn };
}

function componentFolders(root: string): Set<string> {
  const names = new Set<string>();
  const dir = join(root, "src/components");
  if (!existsSync(dir)) return names;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) names.add(entry.name);
  }
  return names;
}

/** Read and validate scripts/ci-checks/<component>.json for every manifest present. */
export function readCheckManifests(root: string): Map<string, CheckManifest> {
  const dir = join(root, DIR);
  const manifests = new Map<string, CheckManifest>();
  if (!existsSync(dir)) return manifests;
  const components = componentFolders(root);
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const file = join(DIR, name);
    if (!statSync(full).isFile() || !/^[a-z0-9-]+\.json$/.test(name)) {
      throw new Error(`Stray file ${file}: expected <component>.json`);
    }
    const component = name.slice(0, -".json".length);
    if (!components.has(component)) {
      throw new Error(`${file}: named after no folder of src/components`);
    }
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(full, "utf8")) as unknown;
    } catch {
      throw new Error(`${file}: invalid JSON`);
    }
    manifests.set(component, parseCheckManifest(file, data));
  }
  return manifests;
}
