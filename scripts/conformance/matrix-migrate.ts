import { unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { checkMatrixProvenance, provenanceFailure } from "../check-matrix-provenance";
import { sha256 } from "./matrix-hash";
import { matrixBindings } from "./matrix-inputs";
import {
  componentPath, componentRecord, composeMatrix, hasSplitMatrix, legacyMatrixPath,
  matrixIndexPath, matrixJson, readMatrix, readMatrixIndex, writeMatrixFile, type ComponentRecord, type Matrix,
} from "./matrix-store";

/** Migrate only from a proved legacy matrix, retaining the exact published bytes. */
export async function migrateMatrix(root: string): Promise<void> {
  if (hasSplitMatrix(root)) throw new Error("The component matrix already exists");
  const check = await checkMatrixProvenance(root);
  if (check.ok === false) throw new Error(provenanceFailure(check.reason));
  const path = join(root, legacyMatrixPath);
  const bytes = Buffer.from(await Bun.file(path).arrayBuffer());
  const { components, sourceHash, measurementHash: _digest, ...header } = JSON.parse(bytes.toString()) as Matrix;
  const composed = Buffer.from(matrixJson(composeMatrix(header, components, sourceHash)));
  assertPublishedMatrixUnchanged(bytes, composed);
  const ids = components.map(component => component.id);
  const bindingIds = (await matrixBindings(root)).bindings.map(binding => binding.id);
  if (new Set(ids).size !== ids.length || bindingIds.length !== ids.length || ids.some(id => !bindingIds.includes(id))) {
    throw new Error("The legacy matrix and fixture roster differ");
  }
  for (const component of components) {
    await writeMatrixFile(root, componentPath(component.id), componentRecord(component));
  }
  await writeMatrixFile(root, matrixIndexPath, { ...header, components: ids });
  await unlink(path);
  console.log(`Split ${ids.length} components. The published matrix bytes are unchanged.`);
}

function rowIds(matrix: Matrix): string[] {
  return matrix.components.flatMap(component => component.properties.map(row => row.id)).sort();
}

/** The cutover is a representation change. Require the exact base output and row IDs. */
export function assertPublishedMatrixUnchanged(before: Buffer, after: Buffer): void {
  const priorIds = rowIds(JSON.parse(before.toString()) as Matrix);
  const nextIds = rowIds(JSON.parse(after.toString()) as Matrix);
  if (new Set(nextIds).size !== nextIds.length || matrixJson(priorIds) !== matrixJson(nextIds)) {
    throw new Error("The matrix split changed the published row IDs");
  }
  if (!before.equals(after)) throw new Error("The matrix split changed the published bytes");
}

export async function verifyMatrixCutover(root: string, base: string | undefined): Promise<void> {
  if (!base || !/^[0-9a-f]{40}$/i.test(base)) throw new Error("Expected a full matrix base SHA");
  const git = (...args: string[]) => Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
  if (git("cat-file", "-e", `${base}^{commit}`).exitCode !== 0) throw new Error(`Missing matrix base ${base}`);
  if (git("cat-file", "-e", `${base}:${matrixIndexPath}`).exitCode === 0) {
    console.log("Matrix cutover: base already uses component records");
    return;
  }
  const previous = git("show", `${base}:${legacyMatrixPath}`);
  if (previous.exitCode !== 0) throw new Error("The pre-split publication is missing from the matrix base");
  if (!hasSplitMatrix(root)) throw new Error("The proposed merge has no split matrix");
  const matrix = await readMatrix(root);
  const composed = Buffer.from(matrixJson(matrix));
  assertPublishedMatrixUnchanged(previous.stdout, composed);
  console.log(`Matrix cutover: unchanged published bytes and ${rowIds(matrix).length} row IDs (SHA-256 ${sha256(composed)})`);
}

/** Remove the old hash envelope while retaining the measured component and its date. */
export async function removeComponentHashes(root: string): Promise<void> {
  const { components } = await readMatrixIndex(root);
  for (const id of components) {
    const path = componentPath(id);
    const { provenance: _provenance, ...record } = await Bun.file(join(root, path)).json() as
      ComponentRecord & { provenance?: { inputHash: string; measurementHash: string } };
    await writeMatrixFile(root, path, record);
  }
  console.log(`Removed stored hashes from ${components.length} component records.`);
}

if (import.meta.main) {
  if (process.argv[2] !== "--remove-component-hashes") throw new Error("Expected --remove-component-hashes");
  await removeComponentHashes(resolve(import.meta.dir, "../.."));
}
