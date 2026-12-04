// scripts/conformance/determinism.ts
import { mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { checkMatrixProvenance, provenanceFailure } from "../check-matrix-provenance";
import { runReferenceChecks, runReferencePlants } from "../check-matrix-references";
import { runMatrixPlants } from "./matrix-plants";
import { matrixJson, readMatrix } from "./matrix-store";

type MatrixRow = { id: string } & Record<string, unknown>;
type Matrix = { components: readonly { id: string; properties: readonly MatrixRow[] }[] };
type FieldDifference = { field: string; run1: unknown; run2: unknown };
type RowDifference = { componentId: string; rowId: string; fields: FieldDifference[] };

function indexRows(matrix: Matrix): Map<string, { componentId: string; row: MatrixRow }> {
  return new Map(matrix.components.flatMap(({ id: componentId, properties }) =>
    properties.map(row => [JSON.stringify([componentId, row.id]), { componentId, row }] as const),
  ));
}

/** Compare the fields of each row by component and row ID, independent of row order. */
export function compareRuns(run1: Matrix, run2: Matrix): RowDifference[] {
  const first = indexRows(run1);
  const second = indexRows(run2);
  const differences: RowDifference[] = [];
  for (const key of new Set([...first.keys(), ...second.keys()])) {
    const left = first.get(key);
    const right = second.get(key);
    const { componentId, row } = (left ?? right)!;
    const fields: FieldDifference[] = [];
    if (left && right) {
      for (const field of new Set([...Object.keys(left.row), ...Object.keys(right.row)])) {
        const run1Value = left.row[field];
        const run2Value = right.row[field];
        if (!isDeepStrictEqual(run1Value, run2Value)) {
          fields.push({ field, run1: run1Value, run2: run2Value });
        }
      }
    } else {
      fields.push({ field: "(row)", run1: left ? "present" : "missing", run2: right ? "present" : "missing" });
    }
    if (fields.length) differences.push({ componentId, rowId: row.id, fields });
  }
  return differences;
}

function reportDifferences(differences: RowDifference[]): void {
  const format = (value: unknown): string => JSON.stringify(value) ?? "(missing)";
  const lines = differences.flatMap(({ componentId, rowId, fields }) => fields.map(({ field, run1, run2 }) =>
    `  ${componentId} ${rowId} ${field}: ${format(run1)} -> ${format(run2)}`,
  ));
  const limit = 25;
  for (const line of lines.slice(0, limit)) console.error(line);
  if (lines.length > limit) console.error(`  ${lines.length - limit} more field differences`);
  console.error(`matrix-determinism: ${differences.length} rows differ between two runs; both kept in analysis/`);
}

async function checkDeterminism(): Promise<number> {
  const root = resolve(import.meta.dir, "../..");
  const provenance = await checkMatrixProvenance(root);
  if (provenance.ok === false) throw new Error(provenanceFailure(provenance.reason));
  await runMatrixPlants(root);
  await runReferencePlants();
  if (await runReferenceChecks()) return 1;
  const baseline = Buffer.from(matrixJson(await readMatrix(root)));
  const analysis = join(root, "analysis");
  const runs: Buffer[] = [];
  const { entries } = await import("./entries");
  const { generateMatrix } = await import("./matrix");
  await mkdir(analysis, { recursive: true });
  const outputs = [1, 2].map(run => join(analysis, `conformance-matrix-run${run}.json`));
  await Promise.all(outputs.map(out => rm(out, { force: true })));
  for (const [index, out] of outputs.entries()) {
    const run = index + 1;
    try {
      await generateMatrix(entries, false, { out });
    } catch (error) {
      console.error(`matrix-determinism: run ${run} failed`, error);
      return 1;
    }
    runs.push(await readFile(out));
  }

  const [first, second] = runs;
  const run1 = JSON.parse(first.toString()) as Matrix;
  const run2 = JSON.parse(second.toString()) as Matrix;
  const differences = compareRuns(run1, run2);
  if (differences.length) {
    reportDifferences(differences);
    return 1;
  }
  if (!first.equals(second)) {
    console.error("matrix-determinism: files differ outside row values; both kept in analysis/");
    return 1;
  }
  if (!first.equals(baseline)) {
    console.error("matrix-determinism: two runs agree but the committed matrix differs (stale or drifted)");
    return 1;
  }
  const rows = run1.components.reduce((count, component) => count + component.properties.length, 0);
  console.log(`matrix-determinism: two runs, ${rows} rows, identical to the published matrix`);
  return 0;
}

if (import.meta.main) process.exitCode = await checkDeterminism();
