/**
 * `matrix:provenance`: the conformance matrix must have been measured on the
 * source tree that carries it.
 *
 * The matrix records a hash of the paths and bytes under `src/`. A rebased
 * checkout or a source archive with the same files has the same hash.
 *
 * Run it by hand with `bun run matrix:provenance`; `release:prepare` runs it
 * before it writes the release commit.
 *
 * The guard catches mistakes, not forgery: a hand edit that refreshes both
 * digests is not a fault it tries to detect, because the nightly measures
 * again. It does refuse an empty matrix and a matrix that lost rows the last
 * release tag had unless `conformance/removed-rows.json` names them. Without
 * a release tag (an exported archive), that row check is skipped.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export type ProvenanceResult =
  | { ok: true; sourceHash: string }
  | { ok: false; reason: string };

const regenerate =
  "Update conformance/reference.json (measured, materialCommit), run `bun run build` and `bun run conformance --matrix` on this tree, and commit the result.";

type Reference = {
  materialCommit?: unknown;
  measured?: unknown;
  reference?: { compose?: { commit?: unknown; version?: unknown } };
  tokenHashes?: unknown;
};

function isIsoDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const isNonEmptyString = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0;

/** Hash regular source files in bytewise order of their repository-relative POSIX paths. */
export async function sourceHash(root: string): Promise<string> {
  const files: { path: Buffer; absolute: string }[] = [];
  async function walk(directory: string, relative: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) await walk(absolute, path);
      else if (entry.isFile()) files.push({ path: Buffer.from(path, "utf8"), absolute });
    }
  }
  await walk(join(root, "src"), "src");
  files.sort((a, b) => Buffer.compare(a.path, b.path));
  const hash = createHash("sha256");
  for (const file of files) hash.update(file.path).update("\0").update(await readFile(file.absolute)).update("\0");
  return hash.digest("hex");
}

/** Bind the ordered measurements to the source hash, regardless of JSON formatting or key order. */
export function matrixMeasurementHash(components: readonly unknown[], sourceHash: string): string {
  const canonical = JSON.stringify({ components, sourceHash }, (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]]));
  });
  return createHash("sha256").update(canonical).digest("hex");
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && !/[^0-9a-f]/.test(value);
}

/** Row ids a release intentionally removed, one per line in a JSON array. */
async function readRemovedIds(root: string): Promise<string[]> {
  try {
    const data = await Bun.file(join(root, "conformance", "removed-rows.json")).json() as unknown;
    return Array.isArray(data) ? data.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** The row ids of the last release tag's matrix, or null when git has no tag. */
async function lastReleaseRowIds(root: string): Promise<string[] | null> {
  const git = (args: string[]) => Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "ignore" });
  const tag = git(["describe", "--tags", "--abbrev=0", "--match", "v*"]);
  if (tag.exitCode !== 0) return null;
  const name = tag.stdout.toString().trim();
  if (!name) return null;
  const shown = git(["show", `${name}:conformance/matrix.json`]);
  if (shown.exitCode !== 0) return null;
  try {
    const previous = JSON.parse(shown.stdout.toString()) as { components?: { properties?: { id?: unknown }[] }[] };
    return (previous.components ?? []).flatMap(component => (component.properties ?? []))
      .flatMap(row => (typeof row.id === "string" ? [row.id] : []));
  } catch {
    return null;
  }
}

/** The refusal sentence, the same in the CLI and in `release:prepare`. */
export function provenanceFailure(reason: string): string {
  return `matrix-provenance: ${reason}. ${regenerate}`;
}

export async function checkMatrixProvenance(root: string): Promise<ProvenanceResult> {
  let matrix: { commit?: unknown; sourceHash?: unknown; measurementHash?: unknown; components?: unknown } | null;
  try {
    matrix = JSON.parse(await readFile(join(root, "conformance", "matrix.json"), "utf8"));
  } catch {
    return { ok: false, reason: "conformance/matrix.json is missing or is not JSON" };
  }
  const recorded = matrix?.sourceHash;
  if (!isSha256(recorded)) {
    return { ok: false, reason: "conformance/matrix.json has no valid 64-character lowercase sourceHash" };
  }
  let found: string;
  try {
    found = await sourceHash(root);
  } catch {
    return { ok: false, reason: "could not read src/ to verify its content hash" };
  }
  if (found !== recorded) {
    return { ok: false, reason: `src/ content differs from the measured tree (recorded ${recorded.slice(0, 12)}, found ${found.slice(0, 12)})` };
  }
  const digest = matrix?.measurementHash;
  if (!isSha256(digest)) {
    return { ok: false, reason: "conformance/matrix.json has no valid 64-character lowercase measurementHash" };
  }
  if (!Array.isArray(matrix?.components)) {
    return { ok: false, reason: "conformance/matrix.json has no component measurements" };
  }
  const computed = matrixMeasurementHash(matrix.components, recorded);
  if (computed !== digest) {
    return { ok: false, reason: `matrix rows or sourceHash differ from the measurement record (recorded ${digest.slice(0, 12)}, found ${computed.slice(0, 12)})` };
  }
  const rows = matrix.components.flatMap(component => {
    const properties = (component as { properties?: unknown } | null)?.properties;
    return Array.isArray(properties) ? properties : [];
  });
  const ids = rows.flatMap(row => {
    const id = (row as { id?: unknown } | null)?.id;
    return typeof id === "string" ? [id] : [];
  });
  if (ids.length === 0) {
    return { ok: false, reason: "conformance/matrix.json has no measured rows" };
  }
  const removed = await readRemovedIds(root);
  const baseline = await lastReleaseRowIds(root);
  if (baseline) {
    const present = new Set(ids);
    const allowed = new Set(removed);
    const missing = baseline.filter(id => !present.has(id) && !allowed.has(id));
    if (missing.length) {
      return {
        ok: false,
        reason: `the matrix lost ${missing.length} row(s) the last release had and conformance/removed-rows.json does not name: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ", ..." : ""}`,
      };
    }
  }
  let reference: Reference | null;
  try {
    reference = JSON.parse(await readFile(join(root, "conformance", "reference.json"), "utf8"));
  } catch {
    return { ok: false, reason: "conformance/reference.json is missing or is not JSON" };
  }
  const commit = reference?.materialCommit;
  if (typeof commit !== "string" || commit.length !== 40 || /[^0-9a-f]/i.test(commit)) {
    return { ok: false, reason: "conformance/reference.json materialCommit must be a full 40-character hex SHA" };
  }
  if (commit !== matrix?.commit) {
    return { ok: false, reason: "conformance/reference.json materialCommit does not match conformance/matrix.json commit" };
  }
  if (!isIsoDate(reference?.measured)) {
    return { ok: false, reason: "conformance/reference.json measured must be a real YYYY-MM-DD date" };
  }
  const compose = reference?.reference?.compose;
  if (!isNonEmptyString(compose?.commit) || !isNonEmptyString(compose?.version)) {
    return { ok: false, reason: "conformance/reference.json must specify reference.compose.commit and reference.compose.version" };
  }
  const hashes = reference?.tokenHashes;
  if (!hashes || typeof hashes !== "object" || Array.isArray(hashes) || Object.keys(hashes).length === 0) {
    return { ok: false, reason: "conformance/reference.json tokenHashes must be a non-empty object" };
  }
  return { ok: true, sourceHash: found };
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const result = await checkMatrixProvenance(root);
  if (result.ok === true) {
    console.log(`matrix-provenance: src/ content matches ${result.sourceHash}`);
  } else {
    console.error(provenanceFailure(result.reason));
    process.exitCode = 1;
  }
}
