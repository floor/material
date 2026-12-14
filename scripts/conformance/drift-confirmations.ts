import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

export interface DriftConfirmationEntry {
  id: string;
  issue?: string;
}

export interface DriftConfirmationsFile {
  note?: string;
  confirmed?: (string | DriftConfirmationEntry)[];
}

const DIR = join("conformance", "drift-confirmations");

function parseEntries(
  componentId: string,
  filePath: string,
  data: DriftConfirmationsFile,
): Map<string, string | undefined> {
  const map = new Map<string, string | undefined>();
  const prefix = `${componentId}/`;
  for (const entry of data.confirmed ?? []) {
    const id = typeof entry === "string" ? entry : entry?.id;
    const issue = typeof entry === "string" ? undefined : entry?.issue;
    if (typeof id !== "string" || !id.trim()) {
      throw new Error(`Invalid drift confirmation entry in ${filePath}`);
    }
    if (!id.startsWith(prefix)) {
      throw new Error(`Drift confirmation ${id} in ${filePath} must start with ${prefix}`);
    }
    if (map.has(id)) {
      throw new Error(`Duplicate drift confirmation ${id} in ${filePath}`);
    }
    map.set(id, issue);
  }
  return map;
}

/** Read confirmed drift rows for a single component from conformance/drift-confirmations/<id>.json. */
export async function readComponentDriftConfirmations(
  root: string,
  componentId: string,
): Promise<Map<string, string | undefined>> {
  const rel = join(DIR, `${componentId}.json`);
  const full = join(root, rel);
  if (!existsSync(full)) return new Map();
  const data = await Bun.file(full).json() as DriftConfirmationsFile;
  return parseEntries(componentId, rel, data);
}

/** Read all per-component confirmed drift rows from conformance/drift-confirmations/*.json. */
export async function readAllDriftConfirmations(
  root: string,
): Promise<Map<string, string | undefined>> {
  const dir = join(root, DIR);
  if (!existsSync(dir)) return new Map();
  const files = (await readdir(dir)).filter(name => name.endsWith(".json")).sort();
  const all = new Map<string, string | undefined>();
  for (const file of files) {
    const componentId = file.slice(0, -".json".length);
    const entries = await readComponentDriftConfirmations(root, componentId);
    for (const [id, issue] of entries) {
      if (all.has(id)) {
        throw new Error(`Duplicate drift confirmation ${id} across conformance/drift-confirmations/`);
      }
      all.set(id, issue);
    }
  }
  return all;
}
