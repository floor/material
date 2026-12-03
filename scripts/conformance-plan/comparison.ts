import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { checkMatrixProvenance, provenanceFailure } from "../check-matrix-provenance";
import { matrixBindings, matrixInputs } from "../conformance/matrix-inputs";
import {
  componentPath, matrixIndexPath, matrixJson, readComponentRecords, readMatrixIndex, writeMatrixFile,
  type ComponentRecord, type MatrixIndex, type MatrixRowId,
} from "../conformance/matrix-store";
import { canonicalJson } from "../conformance/matrix-hash";
import { planMatrixInputs } from "./case-plan";
import {
  planComponentMerge, sealComparisonComponent, type ComponentExpectation, type EnginePin, type ParentComponent,
} from "./merge-plan";

function git(root: string, ...args: string[]) {
  const result = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim());
  return result.stdout.toString().trim();
}

function checkout(root: string) {
  if (git(root, "status", "--porcelain", "--untracked-files=normal")) {
    throw new Error(`The comparison checkout must be clean: ${root}`);
  }
  const [revision, ...parents] = git(root, "rev-list", "--parents", "--max-count=1", "HEAD").split(" ");
  if (!revision) throw new Error(`No revision for the comparison checkout: ${root}`);
  return { revision, parents };
}

const snapshotPath = (root: string, revision: string) => join(root, "analysis", "matrix-row-receipts", revision);

async function expectations(root: string, index: MatrixIndex) {
  const reader = await matrixBindings(root);
  const [regular, comparison] = await Promise.all([
    matrixInputs(root, reader), planMatrixInputs(root, reader),
  ]);
  const engines = index.method.browsers.map(name => ({
    name: name as EnginePin["name"], version: index.method.engines[name]!,
  }));
  return new Map(reader.bindings.map(binding => {
    const rows = binding.rows.map(row => {
      const id = reader.matrixRowId(binding.id, row.key);
      const receipt = comparison.rows.get(id);
      if (!receipt) throw new Error(`No comparison receipt for ${id}`);
      return {
        id, receipt: receipt.hash,
        cases: receipt.cases.map(key => {
          const { fixture, id, modes } = comparison.cases.get(key)!;
          return { fixture, id, modes };
        }),
      };
    }).sort((a, b) => a.id.localeCompare(b.id, "en"));
    const expected: ComponentExpectation = {
      id: binding.id, name: binding.name, inputHash: regular.get(binding.id)!, engines, rows,
    };
    return [binding.id, expected] as const;
  }));
}

async function verifiedIndex(root: string) {
  const result = await checkMatrixProvenance(root);
  if (!result.ok) throw new Error(provenanceFailure(result.reason));
  return readMatrixIndex(root);
}

/** Seed comparison receipts from a clean checkout whose existing guard still passes. */
export async function writeComparisonSnapshot(root: string) {
  const { revision } = checkout(root);
  const index = await verifiedIndex(root);
  const [expected, records] = await Promise.all([
    expectations(root, index), readComponentRecords<MatrixRowId>(root, index),
  ]);
  const out = snapshotPath(root, revision);
  const sealed = records.map(record => {
    const { component } = record;
    const data = sealComparisonComponent(expected.get(component.id)!, component.properties);
    if (!matchesPublished(data, record)) throw new Error(`Comparison snapshot would change the published ${component.id} record`);
    return data;
  });
  if (checkout(root).revision !== revision) throw new Error("The comparison checkout moved during snapshot planning");
  for (const data of sealed) await writeMatrixFile(out, componentPath(data.component.id), data);
  await writeMatrixFile(out, matrixIndexPath, index);
  return { revision, out, components: records.length, rows: records.reduce((sum, item) => sum + item.component.properties.length, 0) };
}

function matchesPublished(candidate: ComponentRecord, published: ComponentRecord) {
  return canonicalJson(candidate.component) === canonicalJson(published.component) &&
    candidate.provenance?.inputHash === published.provenance.inputHash &&
    candidate.provenance?.measurementHash === published.provenance.measurementHash;
}

async function snapshotCandidates(path: string, revision: string) {
  const ancestry = checkout(path);
  const index = await verifiedIndex(path);
  const snapshot = snapshotPath(path, revision);
  const snapshotIndex = await readMatrixIndex(snapshot).catch(() => undefined);
  const indexMatches = snapshotIndex && matrixJson(index) === matrixJson(snapshotIndex);
  const [expected, published] = await Promise.all([
    expectations(path, index), readComponentRecords<MatrixRowId>(path, index),
  ]);
  const components = await Promise.all(published.map(async record => {
    const id = record.component.id;
    const candidate = indexMatches ? await readFile(join(snapshot, componentPath(id)), "utf8")
      .then(text => JSON.parse(text) as ComponentRecord).catch(() => undefined) : undefined;
    const accepted = candidate && matchesPublished(candidate, record);
    const parent: ParentComponent<MatrixRowId> = {
      revision, record: accepted ? candidate : record, expected: expected.get(id)!, parentRevisions: ancestry.parents,
      unavailable: accepted ? undefined : `No comparison snapshot of the published ${id} record at ${revision}`,
    };
    return [id, parent] as const;
  }));
  if (ancestry.revision !== revision || checkout(path).revision !== revision) {
    throw new Error(`The parent comparison checkout moved: ${path}`);
  }
  return new Map(components);
}

/** Resolve parent identities from Git, then compare their independently checked receipts. */
export async function compareParentSnapshots(root: string, parentRoots: readonly string[]) {
  const current = checkout(root);
  const supplied = new Map(parentRoots.map(path => [checkout(path).revision, path]));
  if (supplied.size !== parentRoots.length || supplied.size !== current.parents.length ||
    current.parents.some(parent => !supplied.has(parent))) {
    throw new Error("Supply one clean comparison checkout for each direct Git parent");
  }
  const parentData = await Promise.all(current.parents.map(revision => snapshotCandidates(supplied.get(revision)!, revision)));
  const index = await readMatrixIndex(root);
  const expected = await expectations(root, index);
  if (checkout(root).revision !== current.revision) throw new Error("The comparison checkout moved during merge planning");
  return [...expected.values()].map(input =>
    planComponentMerge(input, parentData.flatMap(parent => parent.get(input.id) ?? [])));
}

if (import.meta.main) {
  const [mode, ...parentPaths] = process.argv.slice(2);
  const root = process.cwd();
  if (mode === "--snapshot" && !parentPaths.length) {
    console.log(JSON.stringify(await writeComparisonSnapshot(root), null, 2));
  } else if (mode === "--compare") {
    const plan = await compareParentSnapshots(root, parentPaths.map(path => resolve(path)));
    console.log(matrixJson(plan));
  } else {
    throw new Error("Use --snapshot, or --compare followed by the direct parent checkouts");
  }
}
