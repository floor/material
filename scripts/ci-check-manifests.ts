// scripts/ci-check-manifests.ts
//
// Per-component check manifests for the fast tier. Each
// scripts/ci-checks/<component>.json lists the checks that cover the component
// (the COVERS map, inverted) or marks it as having no check of its own
// (NO_CHECK_OF_ITS_OWN). scripts/ci-checks.ts merges them at read time, so two
// pull requests touching different components edit different files.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface CheckGroup {
  /** The job's name: `browser (<group>)`. */
  group: string;
  /** The engines the job installs. */
  browsers: string;
  /** The package.json scripts the job runs, in order. */
  checks: readonly string[];
  /** Extra arguments passed to the browser check command, if any. */
  args?: string;
}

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

const GROUPS_FILE = join("scripts", "ci-check-groups.json");
const GROUP_KEYS = new Set(["group", "browsers", "checks", "args"]);

/** Strict RFC 8259 JSON parser that rejects duplicate object keys at any depth. */
function parseStrictJson(file: string, text: string): unknown {
  let index = 0;
  const length = text.length;
  const skipWs = (): void => {
    while (index < length) {
      const ch = text[index];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") index++;
      else break;
    }
  };
  const readString = (): string => {
    const start = index;
    if (text[index] !== '"') throw new Error(`${file}: expected JSON string at offset ${index}`);
    index++;
    while (index < length) {
      const ch = text[index]!;
      if (ch === "\\") {
        index += 2;
        continue;
      }
      if (ch === '"') {
        index++;
        try {
          return JSON.parse(text.slice(start, index)) as string;
        } catch {
          throw new Error(`${file}: invalid JSON string at offset ${start}`);
        }
      }
      if (ch.charCodeAt(0) < 0x20) throw new Error(`${file}: unescaped control character in string at offset ${index}`);
      index++;
    }
    throw new Error(`${file}: unterminated JSON string at offset ${start}`);
  };
  const readValue = (): unknown => {
    skipWs();
    if (index >= length) throw new Error(`${file}: unexpected end of JSON`);
    const ch = text[index]!;
    if (ch === '"') return readString();
    if (ch === "[") {
      index++;
      skipWs();
      const items: unknown[] = [];
      if (text[index] === "]") {
        index++;
        return items;
      }
      for (;;) {
        items.push(readValue());
        skipWs();
        if (text[index] === ",") {
          index++;
          continue;
        }
        if (text[index] === "]") {
          index++;
          return items;
        }
        throw new Error(`${file}: expected ',' or ']' at offset ${index}`);
      }
    }
    if (ch === "{") {
      index++;
      skipWs();
      const obj: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      if (text[index] === "}") {
        index++;
        return obj;
      }
      for (;;) {
        skipWs();
        const key = readString();
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
          throw new Error(`${file}: duplicate JSON key ${key}`);
        }
        skipWs();
        if (text[index] !== ":") throw new Error(`${file}: expected ':' after key ${key} at offset ${index}`);
        index++;
        obj[key] = readValue();
        skipWs();
        if (text[index] === ",") {
          index++;
          continue;
        }
        if (text[index] === "}") {
          index++;
          return obj;
        }
        throw new Error(`${file}: expected ',' or '}' at offset ${index}`);
      }
    }
    if (text.startsWith("true", index)) {
      index += 4;
      return true;
    }
    if (text.startsWith("false", index)) {
      index += 5;
      return false;
    }
    if (text.startsWith("null", index)) {
      index += 4;
      return null;
    }
    const num = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (num) {
      index += num[0].length;
      const value = Number(num[0]);
      if (!Number.isFinite(value)) throw new Error(`${file}: invalid JSON number at offset ${index}`);
      return value;
    }
    throw new Error(`${file}: unexpected token at offset ${index}`);
  };
  const value = readValue();
  skipWs();
  if (index !== length) throw new Error(`${file}: trailing content at offset ${index}`);
  return value;
}

/** Parse and strictly validate scripts/ci-check-groups.json from raw JSON text. */
export function parseCheckGroups(file: string, rawText: string): CheckGroup[] {
  if (typeof rawText !== "string") {
    throw new Error(`${file}: check groups input must be JSON text`);
  }
  const data = parseStrictJson(file, rawText);
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(`${file}: check groups must be a non-empty JSON array`);
  }
  const groups: CheckGroup[] = [];
  const seenGroups = new Set<string>();
  const seenChecks = new Set<string>();
  for (let i = 0; i < data.length; i++) {
    const entry = data[i];
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`${file}[${i}]: group entry must be a JSON object`);
    }
    const record = entry as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!GROUP_KEYS.has(key)) throw new Error(`${file}[${i}]: unknown key ${key}`);
    }
    const group = record.group;
    if (typeof group !== "string" || group.trim().length === 0 || group.trim() !== group) {
      throw new Error(`${file}[${i}]: group must be a non-empty trimmed string`);
    }
    if (seenGroups.has(group)) {
      throw new Error(`${file}: duplicate group ${group}`);
    }
    seenGroups.add(group);
    const browsers = record.browsers;
    if (typeof browsers !== "string" || browsers.trim().length === 0 || browsers.trim() !== browsers) {
      throw new Error(`${file}[${i}] (${group}): browsers must be a non-empty trimmed string`);
    }
    const checksRaw = record.checks;
    if (
      !Array.isArray(checksRaw) ||
      checksRaw.length === 0 ||
      !checksRaw.every((check): check is string => typeof check === "string" && check.trim().length > 0 && check.trim() === check)
    ) {
      throw new Error(`${file}[${i}] (${group}): checks must be a non-empty array of check names`);
    }
    const seenInGroup = new Set<string>();
    for (const check of checksRaw) {
      if (seenInGroup.has(check)) {
        throw new Error(`${file}: group ${group}: duplicate check ${check}`);
      }
      seenInGroup.add(check);
      if (seenChecks.has(check)) {
        throw new Error(`${file}: duplicate check ${check}`);
      }
      seenChecks.add(check);
    }
    const args = record.args;
    if (args !== undefined && typeof args !== "string") {
      throw new Error(`${file}[${i}] (${group}): args must be a string`);
    }
    groups.push(args === undefined ? { group, browsers, checks: [...checksRaw] } : { group, browsers, checks: [...checksRaw], args });
  }
  return groups;
}

/** Read and validate scripts/ci-check-groups.json from the repository root. */
export function readCheckGroups(root: string): CheckGroup[] {
  const full = join(root, GROUPS_FILE);
  return parseCheckGroups(GROUPS_FILE, readFileSync(full, "utf8"));
}
