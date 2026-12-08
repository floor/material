import { expect, test } from "bun:test";
import { readMatrix } from "../../scripts/conformance/matrix-store";
import { resolve } from "node:path";

type Row = {
  id: string;
  material: { value: string; engines: unknown };
  status: { spec: string; compose: string };
};

test("publishes the selected chip shape and trailing action gap for both appearances", async () => {
  const matrix = await readMatrix<Row>(resolve(import.meta.dir, "../.."));
  const rows = new Map(matrix.components.flatMap(component => component.properties.map(row => [row.id, row])));
  const samples = [
    ["chips/selected-corner/filter/selected", "CornerFull", "match", "9999px"],
    ["chips/selected-corner/input/selected", "CornerFull", "match", "9999px"],
    ["chips/selected-corner/filter-compat-3-16/selected", "CornerSmall", "no-value", "8px"],
    ["chips/selected-corner/input-compat-3-16/selected", "CornerSmall", "no-value", "8px"],
    ["chips/selected-focus-ring-corner/filter/focus", "10004px", "no-value"],
    ["chips/selected-focus-ring-corner/filter-compat-3-16/focus", "13px", "no-value"],
    ["top-app-bar/trailing-icon-gap/small/rest", "0px", "match", undefined, "match"],
    ["top-app-bar/trailing-icon-gap/small-compact/rest", "0px", "match", undefined, "match"],
    ["top-app-bar/trailing-icon-gap/small-compat-3-16/rest", "8px", "no-value"],
    ["top-app-bar/trailing-icon-gap/small-compact-compat-3-16/rest", "4px", "no-value"],
  ] as const;
  for (const [id, value, compose, radius, spec = "no-value"] of samples) {
    expect(rows.get(id), id).toMatchObject({
      material: { value, engines: null, ...(radius && { resolved: { radius } }) },
      status: { spec, compose },
    });
  }
});
