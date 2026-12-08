// scripts/conformance/rtl.ts
import { mkdir } from "node:fs/promises";
import { readMatrix } from "./matrix-store";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { engines, readFixture, readProbe } from "./matrix";
import { bindings, matrixRowId } from "./matrix-bindings";
import type { Probe } from "./matrix-types";
import type { CaseResult } from "./measure";
import { rtlTwins, skippedRtlRows } from "./rtl-bindings";

type Engine = typeof engines[number];
type Comparison = { actual: string | null; error?: string };
type Material = { value: string; engines?: Partial<Record<Engine, string>> | null };
type Matrix = { components: { properties: { id: string; material: Material }[] }[] };
type ReportRow = {
  id: string; case: string; expected: string;
  expectedEngines: Record<Engine, string>;
  results: Partial<Record<Engine, Comparison>>;
};

const oppositeSide = { left: "right", right: "left" } as const;
const oppositeStyle = new Map([
  ["left", "right"], ["right", "left"],
  ["paddingLeft", "paddingRight"], ["paddingRight", "paddingLeft"],
  ["marginLeft", "marginRight"], ["marginRight", "marginLeft"],
]);

/** Read the same logical edge from an RTL fixture. */
export function mirrorProbe(probe: Probe): Probe {
  if ("inset" in probe && (probe.inset === "left" || probe.inset === "right")) {
    return { ...probe, inset: oppositeSide[probe.inset] };
  }
  if ("contentInset" in probe && (probe.contentInset === "left" || probe.contentInset === "right")) {
    return { ...probe, contentInset: oppositeSide[probe.contentInset] };
  }
  if ("gap" in probe && probe.gap === "right") {
    return { ...probe, part: probe.relativeTo, relativeTo: probe.part };
  }
  if ("sideInsets" in probe) return probe;
  if ("style" in probe) {
    const style = oppositeStyle.get(probe.style);
    if (style) return { ...probe, style };
  }
  throw new Error(`Unsupported horizontal edge probe ${JSON.stringify(probe)}`);
}

function hundredthsOfPixel(value: string): number {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value);
  return match ? Math.round(Number(match[1]) * 100) : NaN;
}

/** Compare a mirrored probe with values expressed in LTR order. */
export function compareRtl(row: CaseResult, probe: Probe, expected: string): Comparison {
  let found: string;
  try {
    found = readProbe(new Map(), row, probe, row.id, value => value);
  } catch (error) {
    return { actual: null, error: error instanceof Error ? error.message : String(error) };
  }
  const actual = "sideInsets" in probe ? found.split(" / ").reverse().join(" / ") : found;
  const values = actual.split(" / ").map(hundredthsOfPixel);
  const target = expected.split(" / ").map(hundredthsOfPixel);
  if (values.length !== target.length || ![...values, ...target].every(Number.isFinite)) {
    return { actual, error: "Expected comparable pixel values" };
  }
  if (values.some((value, index) => Math.abs(value - target[index]!) > 1)) {
    return { actual, error: "Difference exceeds 0.01px" };
  }
  return { actual };
}

async function checkRtl(): Promise<number> {
  const root = resolve(import.meta.dir, "../..");
  const analysis = join(root, "analysis");
  const artifact = "analysis/conformance-rtl.json";
  const matrix = await readMatrix<Matrix["components"][number]["properties"][number]>(root);
  const materials = new Map(matrix.components.flatMap(component =>
    component.properties.map(row => [row.id, row.material] as const),
  ));
  const ltrBindings = new Map(bindings.flatMap(binding => binding.rows.map(row =>
    [matrixRowId(binding.id, row.key), { fixture: binding.fixture, probe: row.probe }] as const,
  )));
  const skipped = skippedRtlRows.flatMap(({ ids, reason }) => ids.map(id => ({ id, reason })));
  const comparedIds = new Set(rtlTwins.map(({ id }) => id));
  for (const { id } of skipped) {
    if (comparedIds.has(id)) throw new Error(`Id is both compared and skipped: ${id}`);
  }
  // A skip names a row that must exist on this head.
  const missingSkips = skipped.filter(({ id }) => !materials.has(id)).map(({ id }) => id);
  if (missingSkips.length) throw new Error(`Skip ids are not in the matrix: ${missingSkips.join(", ")}`);

  const grouped = new Map<string, { row: ReportRow; probe: Probe }[]>();
  const rows = rtlTwins.map(twin => {
    const ltr = ltrBindings.get(twin.id);
    const baseline = materials.get(twin.id);
    if (!baseline || !ltr) throw new Error(`Missing LTR matrix row ${twin.id}`);
    if (!isDeepStrictEqual(twin.probe, mirrorProbe(ltr.probe))) throw new Error(`Invalid mirrored probe for ${twin.id}`);
    const row: ReportRow = {
      id: twin.id, case: twin.case, expected: baseline.value,
      expectedEngines: {
        chromium: baseline.engines?.chromium ?? baseline.value,
        webkit: baseline.engines?.webkit ?? baseline.value,
      },
      results: {},
    };
    const group = grouped.get(ltr.fixture) ?? [];
    group.push({ row, probe: twin.probe });
    grouped.set(ltr.fixture, group);
    return row;
  });
  await mkdir(analysis, { recursive: true });
  for (const [fixture, group] of grouped) {
    const cases = [...new Set(group.map(({ row }) => row.case))];
    for (const engine of engines) {
      try {
        const measurements = await readFixture(fixture, cases, engine);
        for (const { row, probe } of group) {
          row.results[engine] = compareRtl(measurements.get(row.case)!, probe, row.expectedEngines[engine]);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        for (const { row } of group) row.results[engine] = { actual: null, error: message };
      }
    }
  }
  const failures = rows.flatMap(row => engines.flatMap(engine => {
    const result = row.results[engine]!;
    return result.error ? [{ id: row.id, case: row.case, engine, expected: row.expectedEngines[engine], ...result }] : [];
  }));
  const failed = new Set(failures.map(failure => failure.id)).size;
  await Bun.write(join(root, artifact), JSON.stringify({ rows, compared: rows.length, skipped, failures }, null, 2) + "\n");
  console.log(`conformance-rtl: ${rows.length} compared, ${skipped.length} skipped, ${failed} failed; ${artifact}`);
  return failed ? 1 : 0;
}

if (import.meta.main) process.exitCode = await checkRtl();
