import { lstat, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { checkMatrixProvenance, provenanceFailure } from "../check-matrix-provenance";
import { matrixBindings, matrixInputs } from "../conformance/matrix-inputs";
import {
  componentPath, composeMatrix, matrixIndexPath, matrixJson, readComponentRecords, readMatrixIndex, writeMatrixFile,
  type ComponentRecord, type Matrix, type MatrixIndex, type MatrixRowId,
} from "../conformance/matrix-store";
import { canonicalJson, sha256, sourceFiles, sourceHash } from "../conformance/matrix-hash";
import { generateCoverage } from "../conformance/coverage";
import { entries } from "../conformance/entries";
import { engines, generateMatrix, readFixture } from "../conformance/matrix";
import type { CaseResult } from "../conformance/measure";
import type { ComposeReference } from "../conformance/matrix-types";
import { planMatrixInputs } from "./case-plan";
import {
  planComponentMerge, sealComparisonComponent, verifyComparisonComponent,
  type ComponentExpectation, type EnginePin, type ParentComponent,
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

/** Run every planned batch, then hand the legacy row assembler its usual per-engine readings. */
async function readFreshComponent(expected: ComponentExpectation, entry: string) {
  const plan = planComponentMerge(expected, []);
  const byEngine = new Map(expected.engines.map(({ name }) => [name, new Map<string, CaseResult>()]));
  for (const { engine, cases, themeCases, metricCases } of plan.batches) {
    const measured = await readFixture(entry, cases, engine, themeCases, metricCases);
    for (const [id, row] of measured) byEngine.get(engine)!.set(id, row);
  }
  return [...byEngine].map(([engine, measurements]) => ({ engine, measurements }));
}

async function buildWitness(root: string) {
  const stamp = await readFile(join(root, "dist", "source-hash"), "utf8")
    .catch(cause => { throw new Error("Run bun run build on the comparison checkout before --live-export", { cause }); });
  if (stamp.trim() !== await sourceHash(root)) {
    throw new Error("dist/source-hash differs from the comparison checkout. Run bun run build on this revision.");
  }
  const paths = await sourceFiles(root, "dist");
  if (!paths.includes("dist/index.js") || !paths.includes("dist/styles.css")) {
    throw new Error("The comparison build is missing dist/index.js or dist/styles.css");
  }
  const digests = [];
  for (const path of paths) digests.push([path, sha256(await readFile(join(root, path)))]);
  return sha256(canonicalJson(digests));
}

async function verifyEngines(index: MatrixIndex) {
  if (canonicalJson(index.method.browsers) !== canonicalJson(engines)) {
    throw new Error("Live export requires the published Chromium and WebKit roster in order");
  }
  const playwright = await import("playwright");
  const versions: Record<string, string> = {};
  for (const engine of engines) {
    const browser = await playwright[engine].launch({ headless: true });
    try {
      const version = browser.version();
      if (version !== index.method.engines[engine]) {
        throw new Error(`${engine} reported version ${version}, expected ${index.method.engines[engine]}`);
      }
      versions[engine] = version;
      console.error(`Live export engine: ${engine} ${version}`);
    } finally {
      await browser.close();
    }
  }
  return versions;
}

type LiveRow = MatrixRowId & { compose: ComposeReference };

async function liveExport(root: string, out: string) {
  if (await realpath(root) !== await realpath(resolve(import.meta.dir, "../.."))) {
    throw new Error("Run --live-export from the root of the comparison runner's checkout");
  }
  const { revision } = checkout(root);
  if (await lstat(out).then(() => true, error => {
    if (error.code !== "ENOENT") throw error;
    return false;
  })) throw new Error(`Live export requires a new output directory: ${out}`);
  const witness = await buildWitness(root);
  const index = await readMatrixIndex(root);
  const expected = await expectations(root, index);
  const versions = await verifyEngines(index);
  const temporary = await mkdtemp(join(tmpdir(), "material-matrix-live-"));
  const matrixFile = join(temporary, "matrix.json");
  try {
    await generateMatrix(entries, false, {
      out: matrixFile,
      readComponent: (binding, entry) => readFreshComponent(expected.get(binding.id)!, entry),
    });
    const matrix = await Bun.file(matrixFile).json() as Matrix<LiveRow>;
    const afterIndex = await readMatrixIndex(root);
    const fresh = await expectations(root, afterIndex);
    if (await buildWitness(root) !== witness || checkout(root).revision !== revision) {
      throw new Error("The comparison revision or its build moved during live export");
    }
    if (matrixJson(index) !== matrixJson(afterIndex) || canonicalJson([...expected]) !== canonicalJson([...fresh])) {
      throw new Error("Matrix inputs moved during live export");
    }
    return await publishLiveExport(out, afterIndex, matrix, fresh, revision, versions);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Verify the serialized component proofs before publishing the two aggregate files. */
async function publishLiveExport(
  out: string, index: MatrixIndex, matrix: Matrix<LiveRow>, expected: ReadonlyMap<string, ComponentExpectation>,
  revision: string, versions: Record<string, string>,
) {
  if (matrixJson(composeMatrix(index, matrix.components, matrix.sourceHash)) !== matrixJson(matrix) ||
      canonicalJson(index.components) !== canonicalJson(matrix.components.map(({ id }) => id)) ||
      canonicalJson(versions) !== canonicalJson(index.method.engines)) {
    throw new Error("The live matrix differs from the ordered index or published engine pins");
  }
  const sealed = matrix.components.map(component => sealComparisonComponent(expected.get(component.id)!, component.properties));
  await mkdir(dirname(out), { recursive: true });
  await mkdir(out);
  try {
    for (const record of sealed) await writeMatrixFile(out, componentPath(record.component.id), record);
    await writeMatrixFile(out, matrixIndexPath, index);
    const records = await readComponentRecords<LiveRow>(out, index);
    let rows = 0;
    let reusedRows = 0;
    for (const record of records) {
      verifyComparisonComponent(record, expected.get(record.component.id)!, []);
      rows += record.component.properties.length;
      reusedRows += Object.keys(record.provenance.rowReceipts.reusedFrom).length;
    }
    if (reusedRows) throw new Error("Live export cannot reuse rows");
    const verified = composeMatrix(index, records.map(record => record.component), matrix.sourceHash);
    if (matrixJson(verified) !== matrixJson(matrix)) throw new Error("The serialized proofs changed the live matrix");
    const coverage = await generateCoverage(verified);
    await writeMatrixFile(out, "matrix.json", verified);
    await Bun.write(join(out, "coverage.json"), coverage);
    return { revision, out, components: records.length, rows, engines: versions, reusedRows };
  } catch (error) {
    await rm(out, { recursive: true, force: true });
    throw error;
  }
}

if (import.meta.main) {
  const [mode, ...paths] = process.argv.slice(2);
  const root = process.cwd();
  if (mode === "--snapshot" && !paths.length) {
    console.log(JSON.stringify(await writeComparisonSnapshot(root), null, 2));
  } else if (mode === "--compare") {
    const plan = await compareParentSnapshots(root, paths.map(path => resolve(path)));
    console.log(matrixJson(plan));
  } else if (mode === "--live-export" && paths.length === 1 && paths[0] && !paths[0].startsWith("--")) {
    console.log(JSON.stringify(await liveExport(root, resolve(paths[0])), null, 2));
  } else {
    throw new Error("Use --snapshot, --compare <direct parent checkouts>, or --live-export <output-directory>");
  }
}
