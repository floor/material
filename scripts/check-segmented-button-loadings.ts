#!/usr/bin/env bun
// scripts/check-segmented-button-loadings.ts
/**
 * The segmented button is an opt-in entry: `material/styles/segmented-button`
 * is loaded beside either the all-in-one `material/styles` or the selective
 * `material/styles/base`. The all-in-one sheet is unlayered and the opt-in
 * sheet is layered, so a rule the opt-in sheet shares with another component
 * would lose in one loading and win in the other.
 *
 * This reads every segmented-button row of the conformance matrix under both
 * loadings and fails when any value differs. Needs a build (`bun run build`).
 *
 *   bun run scripts/check-segmented-button-loadings.ts [--webkit]
 */
import { readProbe } from "./conformance/matrix";
import { bindings, matrixRowId } from "./conformance/matrix-bindings";
import { createConformanceHarness, fixtureEngine, type CaseResult } from "./conformance/measure";
import { cases, optInStyles } from "./conformance/segmented-button-cases";

const binding = bindings.find(entry => entry.fixture === "segmented-button");
if (!binding) throw new Error("No segmented-button rows in the matrix bindings");
const wanted = new Set(binding.rows.map(row => row.case));
const chosen = cases.filter(testCase => wanted.has(testCase.id));
const engine = fixtureEngine();

const measure = async (baseSheet: "full" | "base"): Promise<Map<string, CaseResult>> => {
  const harness = await createConformanceHarness({ component: "segmented-button", engine, optInStyles, baseSheet });
  try {
    if (harness.source !== "dist") throw new Error("Build the package first: the loadings compare built sheets");
    return new Map((await harness.measure(chosen)).map(row => [row.id, row]));
  } finally {
    await harness.close();
  }
};

const full = await measure("full");
const base = await measure("base");
const read = (results: Map<string, CaseResult>, row: (typeof binding.rows)[number], id: string) => {
  const result = results.get(row.case);
  if (!result) throw new Error(`${id}: case ${row.case} was not measured`);
  return readProbe(results, result, row.probe, id, value => value);
};

const differences: string[] = [];
for (const row of binding.rows) {
  const id = matrixRowId(binding.id, row.key);
  const withFull = read(full, row, id);
  const withBase = read(base, row, id);
  if (withFull !== withBase) differences.push(`${id}: material/styles ${withFull}, material/styles/base ${withBase}`);
}

for (const line of differences) console.error(`segmented-button loadings: ${line}`);
console.log(`segmented-button loadings (${engine}): ${binding.rows.length - differences.length} of ${binding.rows.length} rows match under both loadings`);
if (differences.length) process.exitCode = 1;
