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
    const padding = (value: string, status: Status) => ({ ...row(value, status), spec: { value: "4dp" } });
    expect(compareRows(
      [padding("4px", "match")],
      [padding("3.98px", "drift")],
    )).toEqual([]);
  });

  test.each([
    ["button/hit-target-height/filled-s/density-minus-3", "48dp minimum", "48px", "47.98px"],
    ["navigation-rail/item-hit-width/modal-expanded/rest", "Full rail width", "280px", "280.02px"],
  ])("keeps a threshold status change on %s", (id, reference, committed, firefox) => {
    const spec = { value: reference };
    expect(compareRows([{ ...row(committed), id, spec }], [{ ...row(firefox, "drift"), id, spec }])).toEqual([{
      id, fields: [{ field: "status.spec", committed: "match", firefox: "drift" }],
    }]);
  });

  test("keeps a status change the unchanged reference cannot explain", () => {
    expect(compareRows([row("39.98px", "match")], [row("40px", "drift")])).toEqual([{
      id: "button/height", fields: [{ field: "status.spec", committed: "match", firefox: "drift" }],
    }]);
  });

  test("reports a reference change and its status inside the length tolerance", () => {
    expect(compareRows([row()], [{ ...row("39.98px", "drift"), spec: { value: "48dp" } }])).toEqual([{
      id: "button/height", fields: [
        { field: "status.spec", committed: "match", firefox: "drift" },
        { field: "spec.value", committed: "40dp", firefox: "48dp" },
      ],
    }]);
  });

  test("reports a changed hide-delay status within the timer tolerance", () => {
    const id = "tooltip/hide-delay/plain/after-pointer-exit";
    const spec = { value: "1500ms" };
    expect(compareRows([{ ...row("1500ms"), id, spec }], [{ ...row("1525ms", "drift"), id, spec }])).toEqual([{
      id, fields: [{ field: "status.spec", committed: "match", firefox: "drift" }],
    }]);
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

  test("accepts a reordered clone of the resolved colours", () => {
    const committed = { light: "#625B71", dark: "#CCC2DC", seed: "#4D6357" };
    const firefox = { seed: "#4D6357", light: "#625B71", dark: "#CCC2DC" };
    expect(compareRows(
      [{ ...row(), material: { value: "Secondary", resolved: committed, resolvedEngines: { webkit: committed } } }],
      [{ ...row(), material: { value: "Secondary", resolved: firefox, resolvedEngines: { webkit: firefox } } }],
    )).toEqual([]);
  });

  test("equates quoted and unquoted multi-word CSS font family names", () => {
    const typography = (font: string, lineHeight = "52px") => ({
      ...row(), id: "timepicker/field-font/input", aspect: "typography",
      material: { value: font, resolved: { font, lineHeight } },
    });
    const chromium = typography('"Google Sans", Roboto, sans-serif');
    const firefox = typography("Google Sans, Roboto, sans-serif");
    expect(compareRows([chromium], [firefox])).toEqual([]);
    expect(compareRows([chromium], [typography(firefox.material.value, "54px")])
      .flatMap(difference => difference.fields.map(field => field.field))).toEqual(["material.resolved"]);
  });

  test("compares generated font-family tokens classified as other", () => {
    const font = (value: string) => ({
      ...row(value), id: "text-field/m3/filled-text-field/input-text/font", aspect: "other",
    });
    expect(compareRows(
      [font('"Google Sans Text", Roboto, sans-serif')],
      [font("Google Sans Text, Roboto, sans-serif")],
    )).toEqual([]);
  });

  test("keeps family order, quoted generic names, and quoted commas significant", () => {
    const typography = (value: string) => ({
      ...row(value), id: "timepicker/field-font/input", aspect: "typography",
    });
    for (const [left, right] of [
      ['"Google Sans", Roboto, sans-serif', 'Roboto, "Google Sans", sans-serif'],
      ['"serif", "Google Sans"', 'serif, Google Sans'],
      ['"Google Sans, Roboto", sans-serif', 'Google Sans, Roboto, sans-serif'],
    ] as const) {
      expect(compareRows([typography(left)], [typography(right)])).toHaveLength(1);
    }
  });

  test("equates normal and zero tracking on measured typography scalars", () => {
    const tracking = (value: string) => ({
      ...row(value), id: "timepicker/m3/time-input/time-input-field/label-text/tracking", aspect: "typography",
    });
    expect(compareRows([tracking("0")], [tracking("normal")])).toEqual([]);
    expect(compareRows([tracking("0px")], [tracking("normal")])).toEqual([]);
    expect(compareRows([tracking("0.1px")], [tracking("normal")])).toHaveLength(1);
    expect(compareRows([row("0")], [row("normal")])).toHaveLength(1);
  });

  test("rejects duplicate rows in either matrix", () => {
    expect(() => compareRows([row(), row("41px")], [row()])).toThrow("Duplicate row id button/height in committed matrix");
    expect(() => compareRows([row()], [row(), row("41px")])).toThrow("Duplicate row id button/height in Firefox matrix");
  });
});
