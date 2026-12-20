import { resolve } from "node:path";
import { checkMatrixProvenance, provenanceFailure } from "../check-matrix-provenance";
import { runReferenceChecks, runReferencePlants } from "../check-matrix-references";
import { entries } from "./entries";
import { generateMatrix } from "./matrix";
import { compareMatrix, referenceRulesChanged } from "./matrix-changes";
import { runMatrixPlants } from "./matrix-plants";
import { readMatrixIndex } from "./matrix-store";

const root = resolve(import.meta.dir, "../..");
const provenance = await checkMatrixProvenance(root);
if (provenance.ok === false) throw new Error(provenanceFailure(provenance.reason));
const base = process.env.MATRIX_BASE_SHA;
const stateDriver = Bun.spawn([process.execPath, resolve(import.meta.dir, "check-state-driver.ts")], {
  stdout: "inherit",
  stderr: "inherit",
});
if (await stateDriver.exited !== 0) throw new Error("Conformance state driver check failed");
const { components: ids } = await readMatrixIndex(root);
const comparison = await compareMatrix(root, ids, base);
const components = comparison.components;
if (components.length) {
  console.log(`Checking matrix components (${comparison.reason}): ${components.join(", ")}`);
  await generateMatrix(entries, true, { components });
  await runMatrixPlants(root, components);
} else {
  console.log(`The proposed merge has no changed matrix records (${comparison.reason}). Provenance passed.`);
}
const referenceComponents = referenceRulesChanged(root, base) ? ids : components;
if (referenceComponents.length) {
  await runReferencePlants(referenceComponents);
  process.exitCode = await runReferenceChecks(referenceComponents);
}
