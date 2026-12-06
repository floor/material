import { expect, test } from "bun:test";
import { bindings } from "../../scripts/conformance/matrix-bindings";
import { segmentedButtonDisabled, segmentedButtonStates } from "../../scripts/conformance/segmented-button-bindings";
import { splitButtonDisabledElevation, splitButtonStates } from "../../scripts/conformance/split-button-bindings";

test("the split and outlined segmented batches bind every active state exactly once", () => {
  for (const [component, batch, count] of [
    ["split-button", splitButtonStates(), 164],
    ["segmented-button", segmentedButtonStates(), 26],
  ] as const) {
    expect(batch.refusals).toEqual([]);
    expect(batch.skippedState).toEqual([]);
    expect(batch.rows).toHaveLength(count);
    expect(new Set(batch.rows.map(row => row.key)).size).toBe(count);
    const keys = new Set(batch.rows.map(row => row.key));
    const registered = bindings.find(binding => binding.id === component)!.rows
      .filter(row => keys.has(`${component}/${row.key}`));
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

test("disabled paint and elevation add the pinned cases without replacing state rows", () => {
  for (const [component, batch, stateBatch, count] of [
    ["split-button", splitButtonDisabledElevation(), splitButtonStates(), 38],
    ["segmented-button", segmentedButtonDisabled(), segmentedButtonStates(), 6],
  ] as const) {
    expect(batch.refusals).toEqual([]);
    expect(batch.skippedState).toEqual([]);
    expect(batch.rows).toHaveLength(count);
    const expected = [...stateBatch.rows, ...batch.rows].map(row => row.key);
    const registered = bindings.find(binding => binding.id === component)!.rows.filter(row => row.key.startsWith("m3/"));
    expect(new Set(expected).size).toBe(expected.length);
    expect(registered.map(row => `${component}/${row.key}`)).toEqual(expected);
  }
  expect(splitButtonDisabledElevation().rows.filter(row => row.aspect === "elevation")).toHaveLength(12);
});

test("disabled content and borders read the opacity of the painted channel", () => {
  const { rows } = splitButtonDisabledElevation();
  const filled = rows.find(row => row.key.endsWith("/button/filled/disabled/label-text/opacity"))!;
  expect(filled.probe).toEqual({ part: "leading label", read: "opacity", paint: "color" });
  const outlined = rows.find(row => row.key.endsWith("/button/outlined/selected/disabled/container/color"))!;
  expect(outlined.case).toBe("outlined/m/disabled (selected trailing)");
  expect(outlined.probe.part).toBe("trailing");

  const border = segmentedButtonDisabled().rows.find(row => row.key.endsWith("/disabled/outline/opacity"))!;
  expect(border.case).toBe("single/disabled (selected)");
  expect(border.probe).toEqual({ part: "paint", read: "opacity", paint: "borderTopColor" });
});

test("outlined disabled border aliases keep separate citations for one reading", () => {
  const { rows } = splitButtonDisabledElevation();
  const outline = rows.find(row => row.key.endsWith("/outlined/disabled/outline/color"))!;
  const unselected = rows.find(row => row.key.endsWith("/outlined/unselected/disabled/outline/color"))!;
  expect(outline.key).not.toBe(unselected.key);
  expect(outline.token).toBe("OutlinedButtonTokens.DisabledOutlineColor");
  expect(unselected.token).toBe("OutlinedButtonTokens.UnselectedDisabledOutlineColor");
  expect(outline.case).toBe(unselected.case);
  expect(outline.probe).toEqual(unselected.probe);
});
