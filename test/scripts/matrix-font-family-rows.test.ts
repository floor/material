// Every row whose probe reads font-family must record the measured font stack,
// never a typescale role, and compare against the family like-for-like
// (https://m3.material.io/styles/typography/type-scale-tokens, read 2026-12-15;
// https://m3.material.io/components/menus/specs, read 2026-12-15).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bindings, matrixRowId } from "../../scripts/conformance/matrix-bindings";

const root = join(import.meta.dir, "../..");
const ROLE = /^(?:Display|Headline|Title|Body|Label)(?:Large|Medium|Small)(?:Prominent)?$/;
const FONT_STACK = /^"?(Google Sans(?: Text)?)"?, Roboto, sans-serif$/;

type MatrixRow = {
  id: string;
  material: { value: string; resolved?: unknown };
  spec: { value: string };
  status: { spec: string };
};

function fontFamilyRows(): { id: string; row: MatrixRow }[] {
  const matrices = new Map<string, Map<string, MatrixRow>>();
  const rows: { id: string; row: MatrixRow }[] = [];
  for (const binding of bindings) {
    for (const row of binding.rows) {
      if (!("style" in row.probe) || row.probe.style !== "fontFamily") continue;
      let matrix = matrices.get(binding.id);
      if (!matrix) {
        const parsed = JSON.parse(readFileSync(join(root, "conformance/matrix", `${binding.id}.json`), "utf8"));
        matrix = new Map(parsed.component.properties.map((property: MatrixRow) => [property.id, property]));
        matrices.set(binding.id, matrix);
      }
      const id = matrixRowId(binding.id, row.key);
      const measured = matrix.get(id);
      if (!measured) throw new Error(`missing font-family matrix row ${id}`);
      rows.push({ id, row: measured });
    }
  }
  return rows;
}

test("every font-family row records the measured stack, never a typescale role", () => {
  const rows = fontFamilyRows();
  expect(rows.length).toBeGreaterThan(0);
  const offenders = rows.flatMap(({ id, row }) => {
    const match = FONT_STACK.exec(row.material.value);
    const first = match?.[1];
    const wrongMatch = row.status.spec === "match" && first !== row.spec.value;
    return ROLE.test(row.material.value) || !match || wrongMatch
      ? [`${id}: ${row.material.value} (spec ${row.spec.value}, ${row.status.spec})`] : [];
  });
  expect(offenders).toEqual([]);
  const mismatched = rows.filter(({ row }) => row.status.spec !== "match").map(({ id }) => id).sort();
  expect(mismatched).toEqual(["dialog/probe/basic/subhead-font"]);
});

test("a font-family row whose metrics resolve uniquely still records the stack", () => {
  const pinned = fontFamilyRows().find(({ id }) => id === "datepicker/docked/date-label-font");
  expect(pinned).toBeDefined();
  expect(pinned!.row.material.resolved).toBeDefined();
  expect(ROLE.test(pinned!.row.material.value)).toBe(false);
  expect(pinned!.row.material.value).toMatch(FONT_STACK);
  expect(pinned!.row.status.spec).toBe("match");
});
