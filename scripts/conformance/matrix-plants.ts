import assert from "node:assert/strict";
import { resolve } from "node:path";
import { verifyComponentRecord } from "../check-matrix-provenance";
import { componentRecord, readComponentRecords, readMatrixIndex } from "./matrix-store";

type MeasuredRow = { id: string; material: { value: string } };

/** Use copies of the real records so verifier-only runs leave the checkout untouched. */
export async function runMatrixPlants(root: string, components?: readonly string[]): Promise<void> {
  const index = await readMatrixIndex(root);
  const records = (await readComponentRecords<MeasuredRow>(root, index))
    .filter(({ component }) => !components || components.includes(component.id));
  for (const record of records) {
    const { component, provenance } = record;
    const ids = component.properties.map(row => row.id);
    assert.equal(verifyComponentRecord(record, ids, provenance.inputHash), false, component.id);

    const edited = structuredClone(record);
    edited.component.properties[0]!.material.value += " (edited)";
    assert.throws(() => verifyComponentRecord(edited, ids, provenance.inputHash), /rows or inputHash differ/);

    const otherHash = (provenance.inputHash.startsWith("0") ? "1" : "0").repeat(64);
    assert.equal(verifyComponentRecord(componentRecord(component, otherHash), ids, provenance.inputHash), true);

    const missing = { ...component, properties: component.properties.slice(1) };
    assert.throws(
      () => verifyComponentRecord(componentRecord(missing, provenance.inputHash), ids, provenance.inputHash),
      /missing bound rows/,
    );
  }
  console.log(`Matrix plants: ${records.length} components, ${records.length * 3} expected refusals, ${records.length} clean restores`);
}

if (import.meta.main) await runMatrixPlants(resolve(import.meta.dir, "../.."));
