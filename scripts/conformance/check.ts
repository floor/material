import { resolve } from "node:path";
import { checkMatrixProvenance, provenanceFailure } from "../check-matrix-provenance";
import { runReferenceChecks, runReferencePlants } from "../check-matrix-references";
import { entries } from "./entries";
import { generateMatrix } from "./matrix";
import { compareMatrix, referenceRulesChanged } from "./matrix-changes";
import { runMatrixPlants } from "./matrix-plants";
import { readMatrixIndex } from "./matrix-store";

export function selectMatrixShard(ids: readonly string[], shardArg: string | undefined): string[] {
  if (!shardArg) return [...ids];
  const match = /^(\d+)\/(\d+)$/.exec(shardArg);
  if (!match) throw new Error(`Invalid --shard value: ${shardArg} (expected <index>/<total>)`);
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (total < 1 || index < 1 || index > total) {
    throw new Error(`Invalid --shard range: ${shardArg} (expected 1 <= index <= total)`);
  }
  return ids.filter((_, i) => i % total === index - 1);
}

if (import.meta.main) {
  const shardArg = process.argv.slice(2).find((arg) => arg.startsWith("--shard="))?.slice("--shard=".length);
  const root = resolve(import.meta.dir, "../..");
  const provenance = await checkMatrixProvenance(root);
  if (provenance.ok === false) throw new Error(provenanceFailure(provenance.reason));
  const base = process.env.MATRIX_BASE_SHA;
  const stateDriver = Bun.spawn([process.execPath, resolve(import.meta.dir, "check-state-driver.ts")], {
    stdout: "inherit",
    stderr: "inherit",
  });
  if (await stateDriver.exited !== 0) throw new Error("Conformance state driver check failed");
  const { components: allIds } = await readMatrixIndex(root);
  const ids = selectMatrixShard(allIds, shardArg);
  const comparison = await compareMatrix(root, ids, base);
  const components = comparison.components;
  if (components.length) {
    console.log(`Checking matrix components${shardArg ? ` [shard ${shardArg}]` : ""} (${comparison.reason}): ${components.join(", ")}`);
    await generateMatrix(entries, true, { components });
    await runMatrixPlants(root, components);
  } else {
    console.log(`The proposed merge has no changed matrix records${shardArg ? ` [shard ${shardArg}]` : ""} (${comparison.reason}). Provenance passed.`);
  }
  const referenceComponents = referenceRulesChanged(root, base) ? ids : components;
  if (referenceComponents.length) {
    await runReferencePlants(referenceComponents);
    process.exitCode = await runReferenceChecks(referenceComponents);
  }
}
