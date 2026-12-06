/**
 * `matrix:provenance`: the conformance matrix must have been measured on the
 * source tree that carries it.
 *
 * Each component record binds its measurements to the paths and bytes of its
 * inputs. A rebased checkout or a source archive with the same inputs has the
 * same hashes.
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
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isSha256, matrixMeasurementHash, sourceHash } from "./conformance/matrix-hash";
import { matrixBindings, matrixInputs } from "./conformance/matrix-inputs";
import {
  componentPath, hasSplitMatrix, legacyMatrixPath, matrixIndexPath, readComponentRecords, readMatrixIndex,
  type ComponentRecord, type MatrixRowId,
} from "./conformance/matrix-store";

export { matrixMeasurementHash, sourceHash } from "./conformance/matrix-hash";

export type ProvenanceResult =
  | { ok: true; sourceHash: string }
  | { ok: false; reason: string };

const regenerate =
  "Run `bun run build` and `bun run conformance --matrix` for the affected components, then commit their records.";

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
  const tag = git(["describe", "--tags", "--abbrev=0", "--match", "v*", "--exclude", "v*-next.*"]);
  if (tag.exitCode !== 0) return null;
  const name = tag.stdout.toString().trim();
  if (!name) return null;
  const index = git(["show", `${name}:${matrixIndexPath}`]);
  if (index.exitCode === 0) {
    const { components } = JSON.parse(index.stdout.toString()) as { components: string[] };
    return components.flatMap(id => {
      const shown = git(["show", `${name}:${componentPath(id)}`]);
      if (shown.exitCode !== 0) throw new Error(`The last release matrix is missing ${id}`);
      return (JSON.parse(shown.stdout.toString()).component.properties as MatrixRowId[]).map(row => row.id);
    });
  }
  const shown = git(["show", `${name}:${legacyMatrixPath}`]);
  if (shown.exitCode !== 0) return null;
  const previous = JSON.parse(shown.stdout.toString()) as { components?: { properties?: { id?: unknown }[] }[] };
  return (previous.components ?? []).flatMap(component => (component.properties ?? []))
    .flatMap(row => (typeof row.id === "string" ? [row.id] : []));
}

/** The refusal sentence, the same in the CLI and in `release:prepare`. */
export function provenanceFailure(reason: string): string {
  return `matrix-provenance: ${reason}. ${regenerate}`;
}

async function checkLegacyProvenance(root: string): Promise<ProvenanceResult> {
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
  return checkSharedProvenance(root, ids, matrix?.commit, found);
}

export async function checkMatrixProvenance(root: string): Promise<ProvenanceResult> {
  if (!hasSplitMatrix(root)) return checkLegacyProvenance(root);
  try {
    const index = await readMatrixIndex(root);
    const records = await readComponentRecords<MatrixRowId>(root, index);
    const reader = await matrixBindings(root);
    const bindingsById = new Map(reader.bindings.map(binding => [binding.id, binding]));
    const orderedIds = [...bindingsById.keys()].sort((a, b) => a.localeCompare(b, "en"));
    if (bindingsById.size !== reader.bindings.length || orderedIds.length !== index.components.length ||
        orderedIds.some((id, position) => id !== index.components[position])) {
      throw new Error("matrix index does not match the ordered fixture roster");
    }
    const manifest = await Bun.file(join(root, "package.json")).json() as { version: string };
    if (index.schema !== 1 || index.material !== manifest.version) {
      throw new Error("matrix index must record schema 1 and the package version");
    }
    if (!isIsoDate(index.measured)) throw new Error("matrix index measured must be a real YYYY-MM-DD date");
    const inputs = await matrixInputs(root, reader);
    const ids = new Set<string>();
    const stale: string[] = [];
    for (const record of records) {
      const id = record.component.id;
      const binding = bindingsById.get(id)!;
      const expected = binding.rows.map(row => reader.matrixRowId(id, row.key));
      if (verifyComponentRecord(record, expected, inputs.get(id)!)) stale.push(id);
      for (const row of record.component.properties) {
        if (ids.has(row.id)) throw new Error(`Duplicate row across matrix components: ${row.id}`);
        ids.add(row.id);
      }
    }
    if (stale.length) throw new Error(`measurement inputs changed for: ${stale.join(", ")}`);
    return await checkSharedProvenance(root, [...ids], index.commit, await sourceHash(root));
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Validate one record without performing a browser run. Returns whether its inputs need refreshing. */
export function verifyComponentRecord(record: ComponentRecord, expectedIds: string[], inputHash: string): boolean {
  const { component, provenance } = record;
  const id = component.id;
  if (!isSha256(provenance?.inputHash) || !isSha256(provenance?.measurementHash)) {
    throw new Error(`${id} has invalid provenance hashes`);
  }
  if (matrixMeasurementHash([component], provenance.inputHash) !== provenance.measurementHash) {
    throw new Error(`${id} rows or inputHash differ from the measurement record`);
  }
  const expected = new Set(expectedIds);
  if (!expected.size || expected.size !== expectedIds.length) throw new Error(`${id} has invalid row bindings`);
  for (const row of component.properties) {
    if (typeof row?.id !== "string" || !expected.delete(row.id)) {
      throw new Error(`${id} has a duplicate or unexpected row: ${row?.id}`);
    }
  }
  if (expected.size) throw new Error(`${id} is missing bound rows: ${[...expected].join(", ")}`);
  return inputHash !== provenance.inputHash;
}

async function checkSharedProvenance(root: string, ids: string[], matrixCommit: unknown, found: string): Promise<ProvenanceResult> {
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
  if (commit !== matrixCommit) {
    return { ok: false, reason: "conformance/reference.json materialCommit does not match the matrix publication commit" };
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
    console.log(`matrix-provenance: checked measurement inputs and src/ content ${result.sourceHash}`);
  } else {
    console.error(provenanceFailure(result.reason));
    process.exitCode = 1;
  }
}
