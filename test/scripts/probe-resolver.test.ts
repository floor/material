import { expect, test } from "bun:test";
import { resolveProbeTargets } from "../../scripts/conformance/probe-resolver-bindings";

test("probe targets preserve pinned role IDs and the Button and Select token grammar", () => {
  const { targets, bypass } = resolveProbeTargets(new Set(["button", "select"]));
  expect(targets.find(row => row.token === "md.comp.button.filled.selected.label-text.color")).toEqual({
    token: "md.comp.button.filled.selected.label-text.color",
    component: "button", role: "md.sys.color.on-primary", part: "label-text", property: "color",
    state: "rest", context: { variant: "filled", toggle: "selected" },
  });
  expect(targets.find(row => row.token === "md.comp.button.focused.state-layer.opacity")).toMatchObject({
    role: "md.sys.state.focus.state-layer-opacity", part: "state-layer", property: "backgroundColor", state: "focus-visible",
  });
  expect(targets.find(row => row.token === "md.comp.outlined-select.text-field.error.focus.caret.color")).toMatchObject({
    component: "select", role: "md.sys.color.error", part: "input-text", property: "caretColor",
    state: "focus-visible", context: { variant: "outlined", scope: "error" },
  });
  expect(bypass.find(row => row.resolution.token === "md.comp.filled-select.text-field.container.height")).toMatchObject({
    component: "select", path: "literal", reason: "No canonical system role",
  });
  expect(bypass.some(row => row.path === "excluded")).toBe(true);
});
