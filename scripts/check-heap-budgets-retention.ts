#!/usr/bin/env bun
// Sensitivity proof for heap-budgets' batch code saturation gate: run
// check-heap-budgets.ts with the hidden --batch-retention=code fixture, which
// retains one unique compiled function per mounted <m-button>, and require it
// to exit 1 with the code saturation failure message.
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const run = Bun.spawnSync(["bun", "run", "scripts/check-heap-budgets.ts", "--batch-retention=code"], {
  cwd: root,
  stdout: "pipe",
  stderr: "pipe",
});
const output = `${run.stdout.toString()}\n${run.stderr.toString()}`;
const batchLine = /^\[batch\][^\n]*/m.exec(output)?.[0];
if (batchLine) console.log(batchLine);
const saturationLine = /batch 50k-10k code saturation \d+ B > 1024 B/.exec(output)?.[0];
if (run.exitCode !== 1 || saturationLine === undefined) {
  console.error(output.slice(-4000));
  throw new Error(
    `Heap budget retention fixture did not fail with the code saturation message (exit ${run.exitCode})`,
  );
}
console.log(saturationLine);
console.log("Heap budgets retention check passed: the retained-code fixture failed the saturation gate.");
