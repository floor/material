import { expect, test } from "bun:test";
import { matchesProbeContext } from "../../scripts/conformance/probe-bindings";
import { provePublishedComponent } from "../../scripts/conformance/probe-component-proof-bindings";
import { publishedReviewInventory, reviewedProbeBindings } from "../../scripts/conformance/probe-reviewed-bindings";
import { resolveProbeTargets } from "../../scripts/conformance/probe-resolver-bindings";

test("probe targets preserve pinned role IDs and the Button and Select token grammar", () => {
  const { targets, bypass } = resolveProbeTargets(new Set(["button", "select"]));
  expect(targets.find(row => row.token === "md.comp.button.filled.selected.label-text.color")).toEqual({
    token: "md.comp.button.filled.selected.label-text.color",
    component: "button", role: "md.sys.color.on-primary", part: "label-text", property: "color",
    state: "rest", context: { variant: "filled", toggle: "selected" },
  });
  expect(bypass.find(row => row.resolution.token === "md.comp.button.focused.state-layer.opacity")).toMatchObject({
    path: "literal", reason: "State-layer opacity uses the declared paint channel",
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

test("generic toggle paint routes only to Button and preserves Split Button targets", () => {
  const { targets } = resolveProbeTargets(new Set(["button", "split-button"]));
  const togglePaint = targets.filter(({ token, context }) => token.startsWith("md.comp.button.") &&
    token.endsWith(".color") && context?.toggle && ["elevated", "filled", "outlined", "tonal"].includes(context.variant ?? ""));
  expect(togglePaint).toHaveLength(100);
  expect(new Set(togglePaint.map(({ component }) => component))).toEqual(new Set(["button"]));
  expect(targets.some(({ component, token }) => component === "split-button" &&
    token === "md.comp.split-button.xsmall.inner-corner.corner-size")).toBe(true);
});

test("canonical probe cases preserve token context and require the exact fixture case", () => {
  const { targets } = resolveProbeTargets(new Set(["button", "icon-button", "switch", "tabs", "split-button"]));
  expect(targets.filter(row => row.fixtureCase)).toHaveLength(12);
  const target = targets.find(row => row.token === "md.comp.icon-button.filled.selected.container.color")!;
  const fixture = { id: "filled/m/toggle selected", component: "icon-button", state: "rest" as const,
    entered: true, context: { variant: "filled", toggle: "selected" }, elements: [] };
  expect(matchesProbeContext(fixture, target)).toBe(true);
  expect(matchesProbeContext({ ...fixture, id: "filled/m/square toggle selected" }, target)).toBe(false);
  expect(matchesProbeContext({ ...fixture, context: { variant: "filled", toggle: "unselected" } }, target)).toBe(false);
});

test("published matrix alias lists protect every named token", () => {
  const aliases = ["md.comp.switch.track.shape", "md.comp.switch.selected.track.color"];
  const [inventory] = publishedReviewInventory("switch", [{ id: "switch/track-colour/selected/rest", m3Tokens: aliases }]);
  expect(aliases.every(alias => inventory?.tokens.has(alias))).toBe(true);
});

test("reviewed inventory joins the legacy spec citation to the measured part and reports missing snapshots", () => {
  const component = "text-field";
  const { targets } = resolveProbeTargets(new Set([component]));
  const published = [{ id: "text-field/container-colour/filled/rest" }];
  const token = "md.comp.filled-text-field.container.color";
  const fixture = {
    component, id: "filled/coverage/rest/baseline-3.16", state: "rest" as const, entered: true,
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
  const trace = {
    schema: 1 as const, sourceHash: "source", deliveries: {
      "elements/css/button.css": { sha256: "a", sheets: {
        button: { ".button": { "background-color": [{ role, part: "container" }, { role }, { role, part: "container", guards: ["@supports"] }] } },
      } },
      "elements/css/select.css": { sha256: "c", sheets: {
        select: { ".select": { "background-color": [{ role, part: "container" }] } },
      } },
    },
  };
  expect(sassWitnesses(snapshot, trace, ["elements/css/button.css"])).toEqual({
    css: theme.css, sidecar: [{ selector: ".button", property: "background-color", role, part: "container" }],
  });
  expect(() => sassWitnesses(snapshot, trace, ["elements/css/select.css"])).toThrow("delivery does not match");
  expect(() => sassWitnesses(snapshot, { ...trace, sourceHash: "another" }, ["elements/css/button.css"]))
    .toThrow("source does not match");
});

test("the unsized regular FAB container shape only matches the default-size fixture", () => {
  const { targets } = resolveProbeTargets(new Set(["fab"]));
  expect(targets.find(row => row.token === "md.comp.fab.container.shape")?.context).toEqual({ size: "default" });
  expect(targets.find(row => row.token === "md.comp.fab.medium.container.shape")?.context).toEqual({ size: "m" });
});
