import { expect, test } from "bun:test";
import { bindings } from "../../scripts/conformance/matrix-bindings";
import { segmentedButtonStates } from "../../scripts/conformance/segmented-button-bindings";
import { splitButtonStates } from "../../scripts/conformance/split-button-bindings";

test("the split and outlined segmented batches bind every active state exactly once", () => {
  for (const [component, batch, count] of [
    ["split-button", splitButtonStates(), 164],
    ["segmented-button", segmentedButtonStates(), 26],
  ] as const) {
    expect(batch.refusals).toEqual([]);
    expect(batch.skippedState).toEqual([]);
    expect(batch.rows).toHaveLength(count);
    expect(new Set(batch.rows.map(row => row.key)).size).toBe(count);
    const registered = bindings.find(binding => binding.id === component)!.rows.filter(row => row.key.startsWith("m3/"));
    expect(registered.map(row => `${component}/${row.key}`)).toEqual(batch.rows.map(row => row.key));
    expect(registered.map(row => row.spec)).toEqual(batch.rows.map(row => row.spec));
  }
});

test("split state colors target the measured half and press uses the ripple", () => {
  const { rows } = splitButtonStates();
  const token = (suffix: string) => rows.find(row => row.key.endsWith(`/button/filled/${suffix.replaceAll(".", "/")}`))!;
  expect(token("selected.pressed.label-text.color").case).toBe("filled/m/pressed (selected leading)");
  expect(token("selected.pressed.state-layer.color").case).toBe("filled/m/pressed (selected trailing)");
  expect(token("selected.pressed.state-layer.color").probe.part).toBe("ripple wave");
  expect(rows.filter(row => row.key.endsWith("/inner-corner/selected/corner-size"))
    .map(row => row.spec.value)).toEqual(["50%", "50%", "50%", "50%", "50%"]);
});

test("segmented selected and unselected states use the matching outlined segment", () => {
  const { rows } = segmentedButtonStates();
  const token = (suffix: string) => rows.find(row => row.key.endsWith(`/outlined-segmented-button/${suffix.replaceAll(".", "/")}`))!;
  expect(token("selected.focus.icon.color").case).toBe("single/focus (selected)");
  expect(token("unselected.pressed.state-layer.color").case).toBe("single/pressed (unselected)");
  expect(token("unselected.pressed.state-layer.color").probe.part).toBe("ripple wave");
  expect(token("focus.indicator.outline.offset").spec.value).toBe("2dp");
  expect(token("focus.indicator.thickness").spec.value).toBe("3dp");
});
