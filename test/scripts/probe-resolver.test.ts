import { expect, test } from "bun:test";
import { reviewedProbeBindings } from "../../scripts/conformance/probe-reviewed-bindings";
import { resolveProbeTargets } from "../../scripts/conformance/probe-resolver-bindings";

test("probe targets preserve pinned role IDs and the Button and Select token grammar", () => {
  const { targets, bypass } = resolveProbeTargets(new Set(["button", "select"]));
  expect(targets.find(row => row.token === "md.comp.button.filled.selected.label-text.color")).toEqual({
    token: "md.comp.button.filled.selected.label-text.color",
    component: "button", role: "md.sys.color.on-primary", part: "label-text", property: "color",
    state: "rest", context: { variant: "filled", toggle: "selected" },
  });
  expect(targets.find(row => row.token === "md.comp.button.focused.state-layer.opacity")).toMatchObject({
    role: "md.sys.state.focus.state-layer-opacity", part: "state-layer", property: "background-color", state: "focus-visible",
  });
  expect(targets.find(row => row.token === "md.comp.outlined-select.text-field.error.focus.caret.color")).toMatchObject({
    component: "select", role: "md.sys.color.error", part: "input-text", property: "caret-color",
    state: "focus-visible", context: { variant: "outlined", scope: "error" },
  });
  expect(bypass.find(row => row.resolution.token === "md.comp.filled-select.text-field.container.height")).toMatchObject({
    component: "select", path: "literal", reason: "No canonical system role",
  });
  expect(bypass.find(row => row.resolution.token === "md.comp.button.trailing-space")).toMatchObject({
    component: "button", path: "literal", reason: "Measurement has no probe helper",
  });
  expect(bypass.some(row => row.path === "excluded")).toBe(true);
});

test("reviewed inventory joins the legacy spec citation to the measured part and reports missing snapshots", () => {
  const component = "select";
  const { targets } = resolveProbeTargets(new Set([component]));
  const published = [{ id: "select/container-colour/filled/rest" }];
  const token = "md.comp.filled-select.text-field.container.color";
  const fixture = {
    component, id: "filled/light/rest", state: "rest" as const, entered: true,
    elements: [{ id: "input", partNames: ["input"], selectors: [], styles: {}, box: { width: 10, height: 10 }, visible: true }],
  };
  expect(reviewedProbeBindings(component, published, targets, [fixture])).toEqual({
    reviewed: [{ token, case: fixture.id, element: "input", property: "background-color" }], unavailable: [],
  });
  const uncaptured = reviewedProbeBindings(component, published, targets, []);
  expect(uncaptured.reviewed).toEqual([]);
  expect(uncaptured.unavailable).toEqual([{
    row: published[0]!.id, token, reason: "Reviewed fixture case is absent or unverified",
  }]);
});
