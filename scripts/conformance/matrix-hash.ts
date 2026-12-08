import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export const sha256 = (value: string | Buffer): string => createHash("sha256").update(value).digest("hex");
export const isSha256 = (value: unknown): value is string =>
  typeof value === "string" && value.length === 64 && !/[^0-9a-f]/.test(value);

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]]));
  });
}

export async function sourceFiles(root: string, directory = "src"): Promise<string[]> {
  const files: string[] = [];
  async function walk(relative: string): Promise<void> {
    for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) files.push(path);
    }
  }
  await walk(directory);
  return files.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

/** The build stamp still covers every regular source file, in bytewise path order. */
export async function sourceHash(root: string): Promise<string> {
  const hash = createHash("sha256");
  for (const path of await sourceFiles(root)) {
    hash.update(path).update("\0").update(await readFile(join(root, path))).update("\0");
  }
  return hash.digest("hex");
}

export function matrixMeasurementHash(components: readonly unknown[], sourceHash: string): string {
  return sha256(canonicalJson({ components, sourceHash }));
}
