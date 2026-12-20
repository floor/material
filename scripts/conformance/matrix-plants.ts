import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  componentRecord, readComponentRecords, readMatrixIndex, sameComponentRecord,
} from "./matrix-store";

type MeasuredRow = { id: string; material: { value: string } };

/** Exercise the check-mode row comparison against copies of the real records. */
export async function runMatrixPlants(root: string, components?: readonly string[]): Promise<void> {
  const index = await readMatrixIndex(root);
  const records = (await readComponentRecords<MeasuredRow>(root, index))
    .filter(({ component }) => !components || components.includes(component.id));
  let differences = 0;
  for (const record of records) {
    const { component } = record;
    assert.equal(sameComponentRecord(record, component), true, component.id);

    const edited = structuredClone(component);
    edited.properties[0]!.material.value += " (edited)";
    assert.equal(sameComponentRecord(componentRecord(component), edited), false, component.id);

    const missing = { ...component, properties: component.properties.slice(1) };
    assert.equal(sameComponentRecord(componentRecord(component), missing), false, component.id);

    const extra = {
      ...component,
      properties: [...component.properties, { id: `${component.id}/extra`, material: { value: "0px" } }],
    };
    assert.equal(sameComponentRecord(componentRecord(component), extra), false, component.id);
    differences += 3;
  }
  console.log(`Matrix plants: ${records.length} components, ${differences} expected differences, ${records.length} clean records`);
}

if (import.meta.main) await runMatrixPlants(resolve(import.meta.dir, "../.."));
