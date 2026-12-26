import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import {
  componentPath, componentRecord, matrixJson, readComponentRecords, readMatrixIndex, sameComponentRecord,
} from "./matrix-store";

type MeasuredRow = { id: string; material: { value: string } };

/** Exercise the check-mode row comparison against copies of the real records. */
export async function runMatrixPlants(root: string, components?: readonly string[]): Promise<void> {
  const index = await readMatrixIndex(root);
  const records = (await readComponentRecords<MeasuredRow>(root, index))
    .filter(({ component }) => !components || components.includes(component.id));
  let differences = 0;
  for (const record of records) {
    const { component, measured } = record;
    const expected = componentRecord(component, measured);
    const committed = await Bun.file(join(root, componentPath(component.id))).text();
    assert.equal(sameComponentRecord(committed, expected), true, component.id);

    const edited = structuredClone(component);
    edited.properties[0]!.material.value += " (edited)";
    assert.equal(sameComponentRecord(matrixJson(componentRecord(edited, measured)), expected), false, component.id);

    const missing = { ...component, properties: component.properties.slice(1) };
    assert.equal(sameComponentRecord(matrixJson(componentRecord(missing, measured)), expected), false, component.id);

    const extra = {
      ...component,
      properties: [...component.properties, { id: `${component.id}/extra`, material: { value: "0px" } }],
    };
    assert.equal(sameComponentRecord(matrixJson(componentRecord(extra, measured)), expected), false, component.id);
    differences += 3;
  }
  console.log(`Matrix plants: ${records.length} components, ${differences} expected differences, ${records.length} clean records`);
}

if (import.meta.main) await runMatrixPlants(resolve(import.meta.dir, "../.."));
