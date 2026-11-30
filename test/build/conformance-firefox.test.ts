// test/build/conformance-firefox.test.ts
import { describe, expect, test } from "bun:test";
import { compareRows } from "../../scripts/conformance/firefox";
import type { Status } from "../../scripts/conformance/matrix-types";

const row = (value = "40px", specStatus: Status = "match") => ({
  id: "button/height",
  material: { value },
  status: { spec: specStatus, compose: "no-value" as const },
  spec: { value: "40dp" },
  compose: { value: null },
});

describe("conformance Firefox twin", () => {
  test("accepts equal rows", () => {
    expect(compareRows([row()], [row()])).toEqual([]);
  });

  test("reports a measured value difference", () => {
    expect(compareRows([row()], [row("41px")])).toEqual([{
      id: "button/height", fields: [{ field: "material.value", committed: "40px", firefox: "41px" }],
    }]);
  });

  test("reports a status difference", () => {
    expect(compareRows([row()], [row("40px", "drift")])).toEqual([{
      id: "button/height", fields: [{ field: "status.spec", committed: "match", firefox: "drift" }],
    }]);
  });

  test("reports missing and extra rows", () => {
    const extra = { ...row(), id: "button/width" };
    expect(compareRows([row()], [extra])).toEqual([
      { id: "button/height", fields: [{ field: "(row)", committed: "present", firefox: "missing" }] },
      { id: "button/width", fields: [{ field: "(row)", committed: "missing", firefox: "present" }] },
    ]);
  });

  test("accepts a length within 0.02 px and reports one beyond it", () => {
    expect(compareRows([row("105.59px / 134.39px")], [row("105.6px / 134.4px")])).toEqual([]);
    expect(compareRows([row("40px")], [row("40.02px")])).toEqual([]);
    expect(compareRows([row("40px")], [row("40.03px")])).toEqual([{
      id: "button/height", fields: [{ field: "material.value", committed: "40px", firefox: "40.03px" }],
    }]);
  });

  test("accepts one 25 ms hide-delay quantum and fails two", () => {
    const hide = (value: string) => ({
      ...row(value), id: "tooltip/hide-delay/plain/after-pointer-exit",
    });
    expect(compareRows([hide("1500ms")], [hide("1525ms")])).toEqual([]);
    expect(compareRows([hide("1500ms")], [hide("1550ms")])).toEqual([{
      id: "tooltip/hide-delay/plain/after-pointer-exit",
      fields: [{ field: "material.value", committed: "1500ms", firefox: "1550ms" }],
    }]);
  });

  test("forgives a status flipped by a value inside the length tolerance", () => {
    expect(compareRows(
      [row("4px", "match")],
      [row("3.98px", "drift")],
    )).toEqual([]);
  });

  test("keeps reporting a status difference on an identical value", () => {
    expect(compareRows([row("40px", "match")], [row("40px", "drift")])).toEqual([{
      id: "button/height", fields: [{ field: "status.spec", committed: "match", firefox: "drift" }],
    }]);
  });

  test("reports a resolved colour difference under the same role", () => {
    const resolved = (dark: string) => ({
      ...row(), material: { value: "Secondary", resolved: { light: "#625B71", dark, seed: "#4D6357" } },
    });
    const differences = compareRows([resolved("#CCC2DC")], [resolved("#FF0000")]);
    expect(differences).toHaveLength(1);
    expect(differences[0]!.fields[0]!.field).toBe("material.resolved");
  });
});
