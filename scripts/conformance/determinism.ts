// scripts/conformance/determinism.ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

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
  const matrixPath = join(root, "conformance", "matrix.json");
  const analysis = join(root, "analysis");
  const baseline = await readFile(matrixPath);
  const runs: Buffer[] = [];
  let previous = baseline;
  await mkdir(analysis, { recursive: true });
  try {
    for (const run of [1, 2]) {
      const child = Bun.spawn([process.execPath, "run", "scripts/conformance/run.ts", "--matrix"], {
        cwd: root, stdout: "inherit", stderr: "inherit",
      });
      const code = await child.exited;
      const bytes = await readFile(matrixPath);
      // A failed child may leave the preceding matrix in place or write a partial result.
      if (code === 0 || !bytes.equals(previous)) {
        await writeFile(join(analysis, `conformance-matrix-run${run}.json`), bytes);
      }
      if (code !== 0) {
        console.error(`matrix-determinism: run ${run} exited with code ${code}`);
        return 1;
      }
      runs.push(bytes);
      previous = bytes;
    }
  } finally {
    await writeFile(matrixPath, baseline);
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
  console.log(`matrix-determinism: two runs, ${rows} rows, identical to conformance/matrix.json`);
  return 0;
}

if (import.meta.main) process.exitCode = await checkDeterminism();
