// scripts/conformance/removed-rows.ts
//
// Per-component removed matrix rows. Each conformance/removed-rows/<prefix>.json
// lists the row ids under <prefix>/ that a release intentionally removed and
// that are still absent from the matrix compared with the last release tag.
// Parallel component PRs edit their own file; an absent or empty directory
// means nothing was removed since the last tag.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const DIR = join("conformance", "removed-rows");
const LEGACY = join("conformance", "removed-rows.json");
const PREFIX = /^[a-z0-9-]+$/;

function parseFile(file: string, data: unknown): string[] {
  if (!Array.isArray(data)) throw new Error(`${file}: removed rows must be a JSON array of row ids`);
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of data) {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`${file}: every removed row must be a non-empty string`);
    }
    if (seen.has(value)) throw new Error(`Duplicate removed row ${value} in ${file}`);
    seen.add(value);
    ids.push(value);
  }
  return ids;
}

function checkOwnership(prefix: string, file: string, ids: readonly string[]): void {
  for (const id of ids) {
    if (!id.startsWith(`${prefix}/`)) {
      throw new Error(`Removed row ${id} in ${file} must start with ${prefix}/`);
    }
  }
}

/** Read one component's removed rows from conformance/removed-rows/<prefix>.json. */
export async function readComponentRemovedRows(root: string, prefix: string): Promise<string[]> {
  if (!PREFIX.test(prefix)) throw new Error(`Invalid component prefix: ${prefix}`);
  const file = join(DIR, `${prefix}.json`);
  const full = join(root, file);
  if (!existsSync(full)) return [];
  const ids = parseFile(file, await Bun.file(full).json() as unknown);
  checkOwnership(prefix, file, ids);
  return ids;
}

/** Read and merge all per-component removed rows from conformance/removed-rows/*.json. */
export async function readRemovedRows(root: string): Promise<string[]> {
  if (existsSync(join(root, LEGACY))) {
    throw new Error(`Stray ${LEGACY}: removed rows are split per component under ${DIR}/`);
  }
  const dir = join(root, DIR);
  if (!existsSync(dir)) return [];
  const files: { prefix: string; file: string; ids: string[] }[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const file = join(DIR, name);
    if (!statSync(full).isFile() || !/^[a-z0-9-]+\.json$/.test(name)) {
      throw new Error(`Stray file ${file}: expected <prefix>.json`);
    }
    const prefix = name.slice(0, -".json".length);
    files.push({ prefix, file, ids: parseFile(file, await Bun.file(full).json() as unknown) });
  }
  // An id appears in exactly one file. The duplicate check runs before the
  // ownership check so an id copied into another component's file is named as
  // the duplicate it is.
  const ids: string[] = [];
  const owners = new Map<string, string>();
  for (const { file, ids: own } of files) {
    for (const id of own) {
      const previous = owners.get(id);
      if (previous) throw new Error(`Duplicate removed row ${id} across ${DIR}/ (${previous} and ${file})`);
      owners.set(id, file);
      ids.push(id);
    }
  }
  for (const { prefix, file, ids: own } of files) checkOwnership(prefix, file, own);
  return ids;
}
