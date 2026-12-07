import { expect, test } from "bun:test";
import { provePublishedComponent } from "../../scripts/conformance/probe-component-proof-bindings";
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
    row: published[0]!.id, token, required: true, reason: "Reviewed fixture case is absent or unverified",
  }]);
});

test("the published-row proof requires a probe receipt and witnesses from its exact stylesheets", () => {
  const file = "components/button/styles.css";
  const digest = "a".repeat(64);
  const snapshot = {
    schema: 1 as const, component: "button", engine: "chromium" as const, complete: true, exit: 0, caseCount: 0, cases: [],
    theme: { kind: "control" as const, source: null, css: [{ file, sha256: digest }] },
  };
  const witnesses = {
    css: [{ file, sha256: "b".repeat(64) }],
    sidecar: [{ selector: ".mtrl-button--filled", role: "md.sys.color.primary", part: "container", property: "background-color" }],
  };
  expect(() => provePublishedComponent(snapshot, witnesses, [], "container", { kind: "colour" })).toThrow("requires a probe-theme receipt");
  expect(() => provePublishedComponent({ ...snapshot, theme: { ...snapshot.theme, kind: "probe" } }, witnesses, [], "container", { kind: "colour" }))
    .toThrow("does not match the probe snapshot");
});

test("Sass witnesses require the measured stylesheet and omit guarded and unknown parts", async () => {
  const { sassWitnesses } = await import("../../scripts/conformance/probe-sass-bindings");
  const theme = {
    kind: "probe" as const, source: "source", css: [{ file: "elements/css/button.css", sha256: "a" }],
  };
  const snapshot = {
    schema: 1 as const, component: "button", engine: "chromium" as const, complete: true, exit: 0, caseCount: 0, cases: [], theme,
  };
  const role = "md.sys.color.primary";
  const ruler = {
    schema: 1 as const, sourceHash: "source", sheetDigests: {
      button: { normal: "a", traced: "b" }, select: { normal: "c", traced: "d" },
    },
    sheets: {
      button: { ".button": { "background-color": [{ role, part: "container" }, { role }, { role, part: "container", guards: ["@supports"] }] } },
      select: { ".select": { "background-color": [{ role, part: "container" }] } },
    },
  };
  expect(sassWitnesses(snapshot, ruler)).toEqual({
    witnesses: { css: theme.css, sidecar: [{ selector: ".button", property: "background-color", role, part: "container" }] },
    unmatchedSheets: ["elements/css/select.css"],
  });
  expect(() => sassWitnesses(snapshot, { ...ruler, sourceHash: "another" })).toThrow("does not match the probe snapshot");
});
