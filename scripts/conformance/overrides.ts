// scripts/conformance/overrides.ts
//
// Per-component overrides for the conformance matrix. Each
// conformance/overrides/<component>.json holds the overrides whose row id
// starts with <component>/; readAllOverrides merges them, so parallel
// component PRs edit their own file instead of one shared overrides.json.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Override } from "./matrix-types";

const DIR = join("conformance", "overrides");
const LEGACY = join("conformance", "overrides.json");
const COMPONENT = /^[a-z0-9-]+$/;

/**
 * Paths of object keys repeated inside one JSON text. JSON.parse silently keeps
 * only the last value of a repeated key, so the raw text is scanned before it.
 */
function duplicateJsonKeyPaths(text: string): string[][] {
  const duplicates: string[][] = [];
  let i = 0;
  const whitespace = (): void => { while (i < text.length && /\s/.test(text[i]!)) i++; };
  const fail = (): never => { throw new SyntaxError("invalid JSON text"); };
  const string = (): string => {
    if (text[i] !== '"') fail();
    const start = i++;
    while (i < text.length) {
      const char = text[i]!;
      if (char === "\\") { i += 2; continue; }
      if (char === '"') { i++; return JSON.parse(text.slice(start, i)) as string; }
      i++;
    }
    return fail();
  };
  const value = (path: string[]): void => {
    whitespace();
    const char = text[i];
    if (char === "{") {
      i++; whitespace();
      if (text[i] === "}") { i++; return; }
      const seen = new Set<string>();
      for (;;) {
        whitespace();
        const key = string();
        const child = [...path, key];
        if (seen.has(key)) duplicates.push(child);
        seen.add(key);
        whitespace();
        if (text[i] !== ":") fail();
        i++;
        value(child);
        whitespace();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "}") { i++; return; }
        fail();
      }
    } else if (char === "[") {
      i++; whitespace();
      if (text[i] === "]") { i++; return; }
      for (;;) {
        value(path);
        whitespace();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "]") { i++; return; }
        fail();
      }
    } else if (char === '"') {
      string();
    } else {
      const start = i;
      while (i < text.length && !/[\s,\]}]/.test(text[i]!)) i++;
      if (i === start) fail();
    }
  };
  value([]);
  return duplicates;
}

function parseJson(file: string, text: string): unknown {
  const data = JSON.parse(text) as unknown;
  const [duplicate] = duplicateJsonKeyPaths(text);
  if (duplicate) {
    throw new Error(duplicate.length === 1
      ? `Duplicate override ${duplicate[0]} in ${file}`
      : `Duplicate key ${duplicate.join(".")} in ${file}`);
  }
  return data;
}

function parseEntry(file: string, id: string, value: unknown): Override {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${file}: override ${id} must be an object`);
  }
  return value as Override;
}

function parseFile(componentId: string, file: string, data: unknown): Record<string, Override> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`${file}: overrides must be a JSON object keyed by row id`);
  }
  const entries: Record<string, Override> = {};
  for (const [id, value] of Object.entries(data)) {
    entries[id] = parseEntry(file, id, value);
  }
  return entries;
}

function checkOwnership(componentId: string, file: string, entries: Record<string, Override>): void {
  const prefix = `${componentId}/`;
  for (const id of Object.keys(entries)) {
    if (!id.startsWith(prefix)) {
      throw new Error(`Override ${id} in ${file} must start with ${prefix}`);
    }
  }
}

/** Read one component's overrides from conformance/overrides/<component>.json. */
export async function readComponentOverrides(root: string, componentId: string): Promise<Record<string, Override>> {
  if (!COMPONENT.test(componentId)) throw new Error(`Invalid component id: ${componentId}`);
  const file = join(DIR, `${componentId}.json`);
  const full = join(root, file);
  if (!existsSync(full)) return {};
  const entries = parseFile(componentId, file, parseJson(file, await Bun.file(full).text()));
  checkOwnership(componentId, file, entries);
  return entries;
}

/** Read and merge all per-component overrides from conformance/overrides/*.json. */
export async function readAllOverrides(root: string): Promise<Record<string, Override>> {
  if (existsSync(join(root, LEGACY))) {
    throw new Error(`Stray ${LEGACY}: overrides are split per component under ${DIR}/`);
  }
  const dir = join(root, DIR);
  if (!existsSync(dir)) return {};
  const files: { componentId: string; file: string; entries: Record<string, Override> }[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const file = join(DIR, name);
    if (!statSync(full).isFile() || !/^[a-z0-9-]+\.json$/.test(name)) {
      throw new Error(`Stray file ${file}: expected <component>.json`);
    }
    const componentId = name.slice(0, -".json".length);
    files.push({ componentId, file, entries: parseFile(componentId, file, parseJson(file, await Bun.file(full).text())) });
  }
  // A row id appears in exactly one file. The duplicate check runs before the
  // ownership check so a key copied into another component's file is named as
  // the duplicate it is.
  const merged: Record<string, Override> = {};
  for (const { componentId, entries } of files) {
    for (const [id, value] of Object.entries(entries)) {
      if (Object.hasOwn(merged, id)) {
        throw new Error(`Duplicate override ${id} across ${DIR}/ (${componentId}.json)`);
      }
      merged[id] = value;
    }
  }
  for (const { componentId, file, entries } of files) checkOwnership(componentId, file, entries);
  return merged;
}
