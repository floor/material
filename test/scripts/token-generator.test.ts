import { expect, test } from "bun:test";
import matrixIndex from "../../conformance/matrix/index.json";
import publishedSpecs from "../../conformance/spec-values.json";
import { appendGeneratedRows, generateComponentRows, generatedTokenSpec, pinnedComponentIds } from "../../scripts/conformance/token-generator";
import { resolveToken } from "../../scripts/conformance/reference-resolver";
import { bindings } from "../../scripts/conformance/matrix-bindings";
import type { RowBinding } from "../../scripts/conformance/matrix-types";
import type { ComponentTables } from "../../scripts/conformance/token-tables";

const tables: ComponentTables = {
  parts: {
    container: "root",
    "state-layer": "steady",
    "pressed.state-layer": "wave",
    "trailing-button.icon": "chevron",
  },
  cases: [
    { match: { variant: "filled" }, fixtureCase: "filled/m/rest" },
    { match: { size: "xs" }, fixtureCase: "filled/xs/rest" },
    { match: { variant: "filled", state: "hover" }, fixtureCase: "filled/m/hover (leading icon)" },
    { match: { variant: "filled", state: "pressed" }, fixtureCase: "filled/m/pressed (leading icon)" },
    { match: { group: "trailing-button", size: "xs" }, fixtureCase: "filled/xs/rest" },
  ],
};

test("state-layer tokens use a held ripple probe or a steady layer from their state", () => {
  const { rows, manual, notMeasurable } = generateComponentRows("split-button", tables);
  const pressed = rows.find(row => row.m3Token === "md.comp.button.filled.pressed.state-layer.opacity");
  const hovered = rows.find(row => row.m3Token === "md.comp.button.filled.hovered.state-layer.opacity");
  expect(pressed).toMatchObject({
    case: "filled/m/pressed (leading icon)", probe: { part: "wave", read: "opacity" },
    spec: { value: "0.1", url: "https://m3.material.io/components/split-button/specs", read: "2026-12-06" },
  });
  expect(hovered?.probe).toEqual({ part: "steady", read: "opacity" });
  // The constrained tables no longer place the selected-pressed colour; the pinned catalogue still carries it unmeasured.
  expect(resolveToken("md.comp.button.filled.selected.pressed.state-layer.color").state).toBe("not-yet-measured");
  expect(rows.length + manual.length + notMeasurable.length).toBe(163);
});

test("qualified token parts and sizes survive normalization", () => {
  const { rows } = generateComponentRows("split-button", tables);
  expect(rows.find(row => row.m3Token === "md.comp.split-button.xsmall.trailing-button.icon.size")).toMatchObject({
    case: "filled/xs/rest", aspect: "size", probe: { part: "chevron", box: "width" },
  });
  expect(rows.find(row => row.m3Token === "md.comp.split-button.xsmall.container.shape")?.probe).toMatchObject({
    part: "root", corners: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"],
  });
});

test("a missing ripple or ambiguous case is reported for manual placement", () => {
  const { "pressed.state-layer": _wave, ...withoutWave } = tables.parts;
  const result = generateComponentRows("split-button", { parts: withoutWave, cases: tables.cases });
  expect(result.manual.find(row => row.token === "md.comp.button.filled.pressed.state-layer.opacity")?.reason).toContain("part");
  const ambiguous = generateComponentRows("split-button", {
    ...tables, cases: [...tables.cases, { match: { variant: "filled" }, fixtureCase: "different/rest" }],
  });
  expect(ambiguous.manual.find(row => row.token === "md.comp.button.filled.container.color")?.reason).toContain("ambiguous");
});

test("motion tokens are accounted for separately from missing table entries", () => {
  const result = generateComponentRows("button-group", { parts: {}, cases: [] });
  expect(result.notMeasurable.length).toBeGreaterThan(0);
  expect(result.notMeasurable.every(item => item.reason === "motion")).toBe(true);
  expect(result.manual.length + result.notMeasurable.length).toBe(55);
});

test("approved bindings retain their object and order and shadow only equivalent generated rows", () => {
  const approved: RowBinding = {
    key: "trailing-icon", property: "Approved icon size", aspect: "size", case: "filled/xs/rest",
    probe: { box: "width", part: "chevron" }, token: "SplitButtonXSmallTokens.TrailingIconSize",
  };
  const { rows } = generateComponentRows("split-button", tables);
  const merged = appendGeneratedRows([approved], rows);
  expect(merged[0]).toBe(approved);
  expect(merged.length).toBe(rows.length);
  expect(merged.some(row => row.m3Token === "md.comp.split-button.xsmall.trailing-button.icon.size")).toBe(false);
});


test("explicit manual suffixes and reviewed approved M3 aliases are distinct", () => {
  const token = "md.comp.button.filled.container.color";
  const scope = generateComponentRows("split-button", tables);
  expect(scope.rows.some(row => row.m3Token === token)).toBe(true);
  expect(appendGeneratedRows([], scope.rows, [token]).some(row => row.m3Token === token)).toBe(false);
  const excluded = generateComponentRows("split-button", {
    ...tables, manual: [{ suffix: "filled.container.color", reason: "review existing paint fixture" }],
  });
  expect(excluded.manual).toContainEqual({ token, reason: "review existing paint fixture" });
  expect(excluded.counts.total).toBe(excluded.counts.placeable + excluded.counts.manual + excluded.counts.notMeasurable + excluded.counts.superseded);
});

test("shadow-colour tokens use the actual outer shadow paint", () => {
  const { rows } = generateComponentRows("split-button", tables);
  const related = rows.find(row => row.m3Token === "md.comp.button.filled.container.shadow-color");
  expect(related).toMatchObject({
    aspect: "colour",
    probe: { part: "root", style: "boxShadow", shadowColour: true },
    spec: { value: "Shadow" },
  });
});

test("the pinned catalogue opens non-Button matrix components", () => {
  const divider = generateComponentRows("divider", {
    parts: { container: "divider" }, cases: [{ match: {}, fixtureCase: "full-width/horizontal/ltr/light" }],
  });
  expect(divider.counts.total).toBe(2);
  expect(divider.rows.find(row => row.m3Token === "md.comp.divider.color")?.spec.value).toBe("OutlineVariant");
  expect(generateComponentRows("datepicker").counts.total).toBe(229);
  expect(generateComponentRows("radios").counts.total).toBe(26);
  expect(generateComponentRows("scroll-field").counts.total).toBe(28);
  expect(generateComponentRows("app-bar").counts.total).toBe(42);
  expect(generateComponentRows("app-bars").counts.total).toBe(42);
  expect(generateComponentRows("bottom-app-bar").counts.total).toBe(6);
  expect(generateComponentRows("toolbar").counts.total).toBe(106);
  expect(generateComponentRows("fab").counts.total).toBe(223);
  expect(generateComponentRows("floating-action-button").counts.total).toBe(223);
  expect(() => generateComponentRows("unmapped-component")).toThrow("Unknown or unpinned M3 component ID: unmapped-component");
});

test("the two pins retain all catalogue tokens without double-counting the curated families", () => {
  const empty: ComponentTables = { parts: {}, cases: [] };
  const ids = pinnedComponentIds();
  expect(ids).toEqual([...matrixIndex.components, "scroll-field"].sort());
  expect(ids.reduce((total, id) => total + generateComponentRows(id, empty).counts.total, 0)).toBe(4933);
  expect(generateComponentRows("text-field", empty).counts.total).toBe(427);
  expect(generateComponentRows("select", empty).counts.total).toBe(212);
  expect(generateComponentRows("split-button", empty).counts.total).toBe(263);
  expect(generatedTokenSpec("split-button", "md.comp.button.filled.pressed.state-layer.opacity")?.value).toBe("0.1");
  expect(generatedTokenSpec("toolbar", "md.comp.bottom-app-bar.container.color")).toBeUndefined();
});

test("rail modes, item controls, orientations and active selection route to distinct parts", () => {
  const rail: ComponentTables = {
    parts: {
      container: "rail",
      "item.active-indicator": "indicator",
      "item.vertical.active-indicator": "vertical indicator",
      "item.label-text": "label",
      "menu.icon": "menu icon",
    },
    cases: [
      { match: { variant: "collapsed" }, fixtureCase: "collapsed" },
      { match: { variant: "expanded" }, fixtureCase: "expanded" },
      { match: { variant: "expanded", scope: "modal" }, fixtureCase: "modal" },
      { match: { group: "item", orientation: "horizontal" }, fixtureCase: "horizontal" },
      { match: { group: "item", orientation: "vertical" }, fixtureCase: "vertical" },
      { match: { group: "item", toggle: "selected" }, fixtureCase: "selected" },
      { match: { group: "item", toggle: "unselected" }, fixtureCase: "unselected" },
      { match: { group: "menu" }, fixtureCase: "menu" },
    ],
  };
  const { rows } = generateComponentRows("navigation-rail", rail);
  const row = (token: string) => rows.find(entry => entry.m3Token === `md.comp.${token}`);
  expect(row("nav-rail.collapsed.container.color")?.case).toBe("collapsed");
  expect(row("nav-rail.expanded.container.color")?.case).toBe("expanded");
  expect(row("nav-rail.expanded.modal.container.color")?.case).toBe("modal");
  expect(row("nav-rail.item.horizontal.active-indicator.height")).toMatchObject({
    case: "horizontal", probe: { part: "indicator", box: "height" },
  });
  expect(row("nav-rail.item.vertical.active-indicator.width")).toMatchObject({
    case: "vertical", probe: { part: "vertical indicator", box: "width" },
  });
  expect(row("nav-rail.item.active.label-text.color")?.case).toBe("selected");
  expect(row("nav-rail.item.inactive.label-text.color")?.case).toBe("unselected");
  // The baseline navigation-rail namespace is not measured against the expressive rail.
  expect(generateComponentRows("navigation-rail").superseded.find(entry => entry.token === "md.comp.navigation-rail.menu.icon.color")?.reason)
    .toContain("superseded by md.comp.nav-rail");
  const ordinary = generateComponentRows("navigation-rail", { ...rail, cases: rail.cases.filter(entry => !entry.match.scope) });
  expect(ordinary.manual.find(entry => entry.token === "md.comp.nav-rail.expanded.modal.container.color")?.reason)
    .toContain("no matching fixture case");
});

test("branded lowered FAB tokens require a lowered case in both families", () => {
  const fixture: ComponentTables = {
    parts: { container: "root", "branded.lowered.container": "lowered" },
    cases: [
      { match: { variant: "branded" }, fixtureCase: "branded" },
      ...(["rest", "focus-visible", "hover", "pressed"] as const).map(state => ({
        match: { variant: "branded", emphasis: "lowered" as const, state }, fixtureCase: `lowered/${state}`,
      })),
    ],
  };
  for (const id of ["fab", "extended-fab"]) {
    const lowered = generateComponentRows(id, fixture).rows.filter(row => row.m3Token.includes(".branded.lowered."));
    expect(lowered).toHaveLength(5);
    expect(lowered.every(row => row.case.startsWith("lowered/") && row.element === "lowered" && row.variant === "branded"))
      .toBe(true);
    const ordinary = generateComponentRows(id, { ...fixture, cases: fixture.cases.slice(0, 1) });
    const held = ordinary.manual.filter(entry => entry.token.includes(".branded.lowered."));
    expect(held).toHaveLength(5);
    expect(held.every(entry => entry.reason.includes("no matching fixture case"))).toBe(true);
  }
});

test("navigation tab tokens with no toggle stay off the unselected tab", () => {
  const { rows, manual } = generateComponentRows("tabs");
  const unmatched = manual.filter(entry => entry.reason.includes("no matching fixture case"));
  expect(unmatched.filter(entry => entry.token.startsWith("md.comp.secondary-navigation-tab."))).toHaveLength(2);
  expect(unmatched.filter(entry => entry.token.startsWith("md.comp.primary-navigation-tab."))).toHaveLength(1);
  expect(rows).toHaveLength(74);
  const layers = rows.filter(row => row.m3Token.includes(".state-layer."));
  expect(layers).toHaveLength(18);
  expect(layers.every(row => row.probe.part === "item")).toBe(true);
  const shared = rows.filter(row => !/\.(?:active|inactive)\./.test(row.m3Token));
  expect(shared).toHaveLength(42);
  const sharedLabels = shared.filter(row => row.aspect === "typography");
  expect(sharedLabels).toHaveLength(8);
  expect(sharedLabels.every(row => row.probe.part === "label" &&
    /-text\/light\/ltr\/selected\/rest\/0$/.test(row.case))).toBe(true);
  expect(manual.find(row => row.token === "md.comp.secondary-navigation-tab.container.height")?.reason)
    .toContain("no matching fixture case");
  const onlyPrimary = generateComponentRows("tabs", {
    parts: { container: "item" }, cases: [{ match: { variant: "primary" }, fixtureCase: "primary-stacked/rest" }],
  });
  expect(onlyPrimary.rows.some(row => row.m3Token.startsWith("md.comp.secondary-navigation-tab."))).toBe(false);
});

test("tonal FAB sets use their matching colour-container variants", () => {
  for (const id of ["fab", "extended-fab"]) {
    const { rows, manual } = generateComponentRows(id);
    for (const colour of ["primary", "secondary", "tertiary"]) {
      const variant = `${colour}-container`;
      const token = `md.comp.${id}.${variant}.container.color`;
      expect(rows.find(row => row.m3Token === token)).toMatchObject({
        variant, case: expect.stringMatching(new RegExp(`^${variant}/`)),
      });
    }
    expect(manual.some(row => row.reason === "unrecognised or ambiguous token name")).toBe(false);
  }
});

test("App Bar tokens distinguish text and icon parts, scrolled paint and flexible height", () => {
  const appBar: ComponentTables = {
    parts: {
      container: "root", title: "title", subtitle: "subtitle",
      "leading-icon": "leadingGlyph", "trailing-icon": "trailingGlyph",
    },
    cases: [
      { match: {}, fixtureCase: "small/rest/light" },
      { match: { size: "s" }, fixtureCase: "small/rest/light" },
      { match: { scope: "on-scroll" }, fixtureCase: "small/scrolled/light" },
      { match: { scope: "with-subtitle" }, fixtureCase: "small/subtitle" },
      { match: { variant: "large-flexible" }, fixtureCase: "small/large-flexible" },
      { match: { variant: "large-flexible", scope: "with-subtitle" }, fixtureCase: "large-flexible/subtitle" },
    ],
  };
  const { rows, manual } = generateComponentRows("app-bar", appBar);
  const row = (tail: string) => rows.find(entry => entry.m3Token === `md.comp.app-bar.${tail}`);
  expect(row("title.color")?.probe).toEqual({ part: "title", style: "color" });
  expect(row("small.title.font")?.probe).toEqual({ part: "title", style: "fontSize" });
  expect(row("leading-icon.color")?.probe).toEqual({ part: "leadingGlyph", style: "color" });
  expect(row("trailing-icon.color")?.probe).toEqual({ part: "trailingGlyph", style: "color" });
  expect(row("on-scroll.container.color")).toMatchObject({
    case: "small/scrolled/light", probe: { part: "root", style: "backgroundColor" },
  });
  expect(row("on-scroll.container.elevation")?.case).toBe("small/scrolled/light");
  expect(row("subtitle.color")?.case).toBe("small/subtitle");
  expect(row("large-flexible.container.height")?.case).toBe("small/large-flexible");
  expect(row("large-flexible.with-subtitle.container.height")).toMatchObject({
    case: "large-flexible/subtitle", probe: { part: "root", box: "height" },
  });
  expect(row("large-flexible.subtitle.font")?.case).toBe("large-flexible/subtitle");
  expect(manual.find(entry => entry.token === "md.comp.app-bar.medium-flexible.title.font")?.reason)
    .toContain("no matching fixture case");
});

test("sheet catalogue families distinguish docked variants from a detached fixture", () => {
  const sheets: ComponentTables = {
    parts: { container: "surface", "focus-visible.container": "handle" },
    cases: [
      { match: {}, fixtureCase: "docked" },
      { match: { variant: "standard" }, fixtureCase: "standard-docked" },
      { match: { variant: "modal" }, fixtureCase: "modal-docked" },
      { match: { state: "focus-visible" }, fixtureCase: "modal-focus" },
      { match: { scope: "detached" }, fixtureCase: "detached" },
    ],
  };
  const bottom = generateComponentRows("bottom-sheet", sheets);
  const side = generateComponentRows("side-sheet", sheets);
  expect(bottom.counts.total).toBe(13);
  expect(side.counts.total).toBe(31);
  const row = (result: typeof bottom, token: string) => result.rows.find(entry => entry.m3Token === `md.comp.sheet.${token}`);
  expect(row(bottom, "bottom.docked.standard.container.elevation")).toMatchObject({
    case: "standard-docked", probe: { part: "surface", read: "elevation" },
  });
  expect(row(bottom, "bottom.docked.modal.container.elevation")?.case).toBe("modal-docked");
  expect(row(bottom, "bottom.focus.indicator.color")).toMatchObject({
    case: "modal-focus", probe: { part: "handle", style: "outlineColor" },
  });
  expect(row(side, "side.docked.container.width")?.case).toBe("docked");
  expect(row(side, "side.detached.container.shape")?.case).toBe("detached");
  expect(generateComponentRows("side-sheet").rows.find(entry => entry.m3Token === "md.comp.sheet.side.docked.container.height")).toMatchObject({
    case: "standard/ltr/end/light",
    probe: { part: "surface", ratio: "height", relativeTo: "viewport" },
    spec: { value: "100%" },
  });
  const docked = generateComponentRows("side-sheet", { ...sheets, cases: sheets.cases.slice(0, 1) });
  expect(docked.manual.find(entry => entry.token === "md.comp.sheet.side.detached.container.shape")?.reason)
    .toContain("no matching fixture case");
  expect(docked.manual.find(entry => entry.token === "md.comp.sheet.side.docked.modal.container.color")?.reason)
    .toContain("no matching fixture case");
});

test("system values resolve paint and spacing, and typescale scalars follow the pinned Compose typescale", () => {
  expect(generatedTokenSpec("toolbar", "md.comp.toolbar.vibrant.container.shape")?.value).toBe("CornerFull");
  expect(generatedTokenSpec("app-bar", "md.comp.app-bar.leading-space")?.value).toBe("4dp");
  expect(generatedTokenSpec("bottom-sheet", "md.comp.sheet.bottom.focus.indicator.outline.offset")?.value).toBe("2dp");
  expect(generatedTokenSpec("bottom-sheet", "md.comp.sheet.bottom.focus.indicator.thickness")?.value).toBe("3dp");
  expect(generatedTokenSpec("navigation-bar", "md.comp.navigation-bar.label-text.size")?.value).toBe("12sp");
  // The site type scale is primary where Compose rounds a tracking value
  // differently; the library paints the site value.
  expect(generatedTokenSpec("lists", "md.comp.list.list-item.leading-avatar-label.tracking")?.value).toBe("0.15px");
  expect(generatedTokenSpec("lists", "md.comp.list.list-item.supporting-text.tracking")?.value).toBe("0.25px");
  expect(generatedTokenSpec("toolbar", "md.comp.toolbar.docked.container.max-spacing")?.value).toBe("32dp (maximum)");
  const scrollField = generateComponentRows("scroll-field", {
    parts: { "state-layer": "layer" }, cases: [{ match: { state: "hover" }, fixtureCase: "hover" }],
  });
  const token = "md.comp.scroll-field.hovered.state-layer.opacity";
  expect(scrollField.rows.find(row => row.m3Token === token)?.spec.value).toBe("0.08");
});

test("menu and select map the four typography scalars to the painted label", () => {
  const menu = generateComponentRows("menu");
  const select = generateComponentRows("select");
  for (const [tail, style] of Object.entries({
    size: "fontSize", "line-height": "lineHeight", tracking: "letterSpacing", weight: "fontWeight",
  })) {
    expect(menu.rows.find(row => row.m3Token === `md.comp.menu.list-item.label-text.${tail}`)?.probe)
      .toEqual({ part: "label", style });
    expect(select.rows.find(row => row.m3Token === `md.comp.outlined-select.menu.list-item.label-text.${tail}`)?.probe)
      .toEqual({ part: "optionText", style });
  }
});

test("a superseded baseline namespace leaves the denominator", () => {
  const rail = generateComponentRows("navigation-rail");
  expect(rail.superseded.filter(entry => entry.token.startsWith("md.comp.navigation-rail."))).toHaveLength(71);
  expect(rail.superseded[0]?.reason).toContain("superseded by md.comp.nav-rail");
  expect([...rail.manual, ...rail.rows.map(row => ({ token: row.m3Token }))].some(entry => entry.token?.startsWith("md.comp.navigation-rail."))).toBe(false);
  const bar = generateComponentRows("navigation-bar");
  expect(bar.superseded.filter(entry => entry.token.startsWith("md.comp.navigation-bar."))).toHaveLength(52);
  expect(bar.superseded[0]?.reason).toContain("superseded by md.comp.nav-bar");
});

test("navigation bar selection and orientation keep item and indicator targets separate", () => {
  const { rows } = generateComponentRows("navigation-bar", {
    parts: { "item.icon": "glyph", "item.vertical.active-indicator": "pill", "focus-visible.container": "item" },
    cases: [
      { match: { group: "item", toggle: "selected" }, fixtureCase: "selected" },
      { match: { group: "item", toggle: "unselected" }, fixtureCase: "unselected" },
      { match: { group: "item", partGroup: "active-indicator", orientation: "vertical" }, fixtureCase: "vertical" },
      { match: { state: "focus-visible" }, fixtureCase: "focus" },
    ],
  });
  const row = (suffix: string) => rows.find(entry => entry.m3Token === `md.comp.nav-bar.item.${suffix}`);
  expect(row("active.icon.color")).toMatchObject({ case: "selected", element: "glyph" });
  expect(row("inactive.icon.color")).toMatchObject({ case: "unselected", element: "glyph" });
  expect(row("vertical.active-indicator.width")).toMatchObject({ case: "vertical", probe: { part: "pill", box: "width" } });
  expect(row("horizontal.active-indicator.height")).toBeUndefined();
  expect(generateComponentRows("navigation-bar").superseded.find(entry => entry.token === "md.comp.navigation-bar.focus.indicator.color")?.reason)
    .toContain("superseded by md.comp.nav-bar");
});

test("a vibrant floating FAB and a standard docked bar use separate toolbar cases", () => {
  const { rows } = generateComponentRows("toolbar", {
    parts: { "fab.container": "fab", container: "bar" },
    cases: [
      { match: { variant: "vibrant", scope: "floating", group: "fab" }, fixtureCase: "floating-fab" },
      { match: { scope: "docked" }, fixtureCase: "docked" },
    ],
  });
  const row = (suffix: string) => rows.find(entry => entry.m3Token === `md.comp.toolbar.${suffix}`);
  expect(row("floating.fab.vibrant.container.color")).toMatchObject({
    case: "floating-fab", element: "fab", variant: "vibrant",
  });
  expect(row("floating.vibrant.container.color")).toBeUndefined();
  expect(row("docked.container.max-spacing")).toMatchObject({
    case: "docked", probe: { part: "bar", style: "columnGap" }, spec: { value: "32dp (maximum)" },
  });
  const docked = generateComponentRows("toolbar");
  expect(docked.rows.find(entry => entry.m3Token === "md.comp.toolbar.docked.container.min-spacing")).toMatchObject({
    case: "docked/standard/base/light", probe: { part: "bar", style: "columnGap" }, spec: { value: "4dp (minimum)" },
  });
  expect(docked.rows.find(entry => entry.m3Token === "md.comp.toolbar.docked.container.max-spacing")).toMatchObject({
    case: "docked/standard/center", probe: { part: "bar", style: "columnGap" }, spec: { value: "32dp (maximum)" },
  });
});

test("the plain tooltip gap requires both a surface and a trigger", () => {
  const tables: ComponentTables = {
    parts: { container: "surface", trigger: "anchor" },
    cases: [
      { match: { variant: "plain" }, fixtureCase: "plain/short/light" },
      { match: {}, fixtureCase: "rich/short/light" },
    ],
  };
  const { rows } = generateComponentRows("tooltip", tables);
  const gap = "md.comp.plain-tooltip.gap.trigger-tooltip";
  expect(rows.find(row => row.m3Token === gap)).toMatchObject({
    case: "plain/short/light", probe: { part: "surface", gap: "vertical", relativeTo: "anchor" },
    spec: { value: "4dp", read: "2026-12-15" },
  });
  expect(rows.find(row => row.m3Token === "md.comp.plain-tooltip.padding.horizontal")?.probe).toEqual({
    part: "surface", styles: ["paddingLeft", "paddingRight"],
  });
  expect(rows.find(row => row.m3Token === "md.comp.rich-tooltip.container.color")?.case).toBe("rich/short/light");
  const withoutTrigger = generateComponentRows("tooltip", { ...tables, parts: { container: "surface" } });
  expect(withoutTrigger.manual).toContainEqual({ token: gap, reason: 'no fixture reference part for "trigger"' });
});

test("chip family, variant and attachment select the measured paint", () => {
  const { rows, manual } = generateComponentRows("chips");
  const row = (token: string) => rows.find(entry => entry.m3Token === `md.comp.${token}`);
  expect(row("assist-chip.flat.outline.color")).toMatchObject({
    case: "assist/rest", probe: { part: "chip", style: "outlineColor" },
  });
  expect(row("filter-chip.selected.pressed.state-layer.color")).toMatchObject({
    case: "filter/selected/pressed", probe: { part: "ripple", style: "backgroundColor" },
  });
  expect(row("input-chip.with-avatar.disabled.avatar.opacity")).toMatchObject({
    case: "input/avatar/disabled", probe: { part: "avatar", read: "opacity" },
  });
  expect(row("chips.filter.elevated.container.elevation")).toMatchObject({
    case: "filter/elevated/rest", probe: { part: "chip", read: "elevation" },
  });
  expect(row("suggestion-chip.label-text.tracking")?.spec.value).toBe("0.1sp");
  expect(manual.some(entry => entry.token === "md.comp.chips.selected.outline.width")).toBe(true);
  expect(row("chips.label-text.type")).toMatchObject({
    case: "assist/rest",
    aspect: "typography",
    probe: { part: "label", style: "fontSize" },
    spec: { value: "LabelLarge" },
  });
});

test("radio icon and steady layer use ring paint and layer geometry", () => {
  const { rows, manual } = generateComponentRows("radios");
  const row = (tail: string) => rows.find(entry => entry.m3Token === `md.comp.radio-button.${tail}`);
  expect(row("disabled.selected.icon.opacity")).toMatchObject({
    case: "selected/disabled", probe: { part: "circle", read: "opacity", paint: "borderTopColor" },
  });
  expect(row("unselected.focus.icon.color")?.probe).toEqual({ part: "circle", style: "borderTopColor" });
  expect(row("state-layer.size")).toBeUndefined();
  expect(manual.find(entry => entry.token === "md.comp.radio-button.state-layer.size")?.reason)
    .toContain("no matching fixture case");
  expect(row("unselected.pressed.state-layer.opacity")).toMatchObject({
    case: "unselected/pressed", probe: { part: "ripple", read: "opacity" }, spec: { value: "0.1" },
  });
});

test("autocomplete label-text type tokens are declared not-measurable without a comparable reference", () => {
  const { rows, noValue, notMeasurable } = generateComponentRows("text-field");
  for (const variant of ["filled", "outlined"] as const) {
    const token = `md.comp.${variant}-autocomplete.menu.list-item.label-text.type`;
    const entry = notMeasurable.find(row => row.token === token);
    expect(entry).toMatchObject({ declared: true });
    expect(entry?.reason).toContain("pinned M3 catalogue carries a null composite .type value");
    expect(entry?.reason).toContain("Compose 1.5.0 pin declares no menu list-item label-text type token");
    expect(entry?.reason).toContain("14px, weight 500, line-height 20px, tracking 0.1px");
    expect(noValue.some(row => row.token === token)).toBe(false);
    expect(rows.some(row => row.m3Token === token)).toBe(false);
  }
});

test("select and autocomplete parse field paint separately from popup paint", () => {
  const select = generateComponentRows("select");
  const field = generateComponentRows("text-field");
  const find = (result: typeof select, token: string) => result.rows.find(row => row.m3Token === `md.comp.${token}`);
  expect(find(select, "outlined-select.text-field.error.focus.outline.color")).toMatchObject({
    case: "outlined/light/error-focus", probe: { part: "outline", style: "borderTopColor" },
  });
  expect(find(select, "filled-select.menu.container.color")).toMatchObject({
    case: "filled/light/popup", probe: { part: "popup", style: "backgroundColor" },
  });
  expect(find(field, "filled-autocomplete.text-field.input-text.color")).toMatchObject({
    case: "filled/coverage/rest", probe: { part: "input", style: "color" },
  });
  expect(find(field, "filled-autocomplete.menu.container.color")).toBeUndefined();
  const publishedSelect = bindings.find(binding => binding.id === "select")!.rows;
  expect(publishedSelect.some(row => row.key === "label-colour/filled/rest")).toBe(true);
  expect(publishedSelect.some(row => row.m3Token === "md.comp.filled-select.text-field.label-text.color")).toBe(false);
});

test("nested picker and dialog tokens use the fixture for their actual family and state", () => {
  const row = (component: string, token: string) => generateComponentRows(component).rows
    .find(entry => entry.m3Token === `md.comp.${token}`);
  expect(row("datepicker", "date-input.modal.header.container.height")).toMatchObject({
    case: "modal-input/single/day/light", probe: { part: "header", box: "height" },
  });
  expect(row("timepicker", "time-picker.period-selector.unselected.focus.label-text.color")?.case).toBe("dial/period-unselected/focus/light");
  expect(row("timepicker", "time-input.period-selector.unselected.focus.label-text.color")?.case).toBe("input/period-unselected/focus/light");
  expect(row("timepicker", "time-picker.time-selector.unselected.focus.label-text.color")?.case).toBe("dial/minutes/focus/light");
  expect(row("dialog", "dialog.subhead.color")?.case).toBe("900/medium/light/subhead");
  expect(row("dialog", "full-screen-dialog.header.icon.size")).toMatchObject({
    case: "360/fullscreen/light/header", probe: { part: "closeIcon", box: "width" },
  });
});

test("baseline menu tokens use baseline cases and preserve explicit selections", () => {
  const menu = generateComponentRows("menu").rows;
  const row = (suffix: string) => menu.find(entry => entry.m3Token === `md.comp.menu.list-item.${suffix}`);
  expect(row("container.height")?.case).toBe("baseline/light/unselected/rest");
  expect(row("focus.label-text.color")?.case).toBe("baseline/light/unselected/focus");
  expect(row("pressed.state-layer.color")?.case).toBe("baseline/light/unselected/pressed");
  expect(row("with-leading-icon.hover.icon.color")?.case).toBe("baseline/light/unselected/hover");
  expect(row("selected.label-text.color")?.case).toBe("baseline/light/selected/rest");
  expect(row("selected.with-leading-icon.leading-icon.color")?.case).toBe("baseline/light/selected/rest");
});

test("menu colour sets and list content resolve to the matching fixture parts", () => {
  const menu = generateComponentRows("menu").rows;
  const listResult = generateComponentRows("list");
  const list = listResult.rows;
  // A token with no toggle reads the selected menu item, never an unselected one (#1118).
  expect(menu.find(row => row.m3Token === "md.comp.menus.vibrant.menu-item.leading-icon.color")).toMatchObject({
    case: "vibrant/light/selected/rest", probe: { part: "icon", style: "color" },
  });
  expect(list.find(row => row.m3Token === "md.comp.list.list-item.overline.color")).toBeUndefined();
  expect(listResult.manual.find(entry => entry.token === "md.comp.list.list-item.overline.color")?.reason)
    .toContain("no matching fixture case");
  expect(list.find(row => row.m3Token === "md.comp.list.reorder.list-item.overline.color")).toBeUndefined();
  expect(list.find(row => row.m3Token === "md.comp.list.reveal.list-item.segmented.container.shape")).toBeUndefined();
  expect(list.find(row => row.m3Token === "md.comp.list.list-item.leading-image.expressive.shape")).toMatchObject({
    case: "segmented/image", probe: { part: "leading", style: "borderTopLeftRadius" },
  });
});

test("rail spacing, switch paint, and sheet subjects retain their measurement coordinates", () => {
  const row = (component: string, token: string) => generateComponentRows(component).rows
    .find(entry => entry.m3Token === `md.comp.${token}`);
  expect(row("navigation-rail", "nav-rail.item.header-space-minimum")).toMatchObject({
    probe: { part: "header", gap: "bottom", relativeTo: "item" },
  });
  expect(row("switch", "switch.unselected.pressed.track.outline.color")).toMatchObject({
    case: "unselected/pressed", probe: { part: "track", style: "borderTopColor" },
  });
  expect(row("switch", "switch.selected.pressed.state-layer.opacity")).toMatchObject({
    case: "selected/pressed", probe: { part: "layer", read: "opacity" },
  });
  expect(row("bottom-sheet", "sheet.bottom.docked.drag-handle.width")).toMatchObject({
    probe: { part: "handleInk", box: "width" },
  });
  expect(row("side-sheet", "sheet.side.docked.headline.color")).toMatchObject({
    case: "standard/ltr/end/light", probe: { part: "title", style: "color" },
  });
  expect(row("side-sheet", "sheet.side.detached.container.shape")).toMatchObject({
    case: "modal/detached",
    probe: { part: "surface", style: "borderTopLeftRadius",
      corners: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"] },
  });
});

test("font-family tokens stay manual while unresolved null typography placeholders emit noValue", () => {
  const fonts = generateComponentRows("badge");
  expect(fonts.manual).toContainEqual({
    token: "md.comp.badge.large.label-text.font",
    reason: "font-family comparison needs a shared font contract",
  });
  const segmented = generateComponentRows("segmented-button");
  expect(segmented.manual).toContainEqual({
    token: "md.comp.outlined-segmented-button.label-text.font",
    reason: "font-family comparison needs a shared font contract",
  });
  const fontToken = "md.comp.outlined-segmented-button.label-text.font";
  expect(bindings.find(binding => binding.id === "segmented-button")!.rows
    .find(row => row.m3Token === fontToken)).toMatchObject({
    case: "single/rest",
    probe: { part: "selected label", style: "fontFamily" },
    spec: generatedTokenSpec("segmented-button", fontToken),
  });
  expect(segmented.manual.find(row => row.token === "md.comp.outlined-segmented-button.label-text.type")?.reason)
    .toMatch(/^no resolved M3 value/);
  // The curated export writes the type properties as placeholders ("Weight",
  // "Size"); the all-components catalogue fills the system reference so the
  // four computed values are placed against the selected label.
  for (const [property, style, value] of [
    ["line-height", "lineHeight", "20.0sp"], ["size", "fontSize", "14sp"],
    ["tracking", "letterSpacing", "0.1sp"], ["weight", "fontWeight", "500"],
  ] as const) {
    expect(segmented.rows.find(row => row.m3Token === `md.comp.outlined-segmented-button.label-text.${property}`))
      .toMatchObject({ case: "single/rest", element: "selected label", probe: { part: "selected label", style }, spec: { value } });
  }
  const snackbar = generateComponentRows("snackbar");
  expect(snackbar.noValue.find(row => row.token === "md.comp.snackbar.supporting-text.type")?.reason)
    .toMatch(/^no resolved M3 value/);
});

test("qualified paint tokens stay manual where the fixture cannot sample a layer", () => {
  const card = generateComponentRows("card");
  expect(card.rows.find(row => row.m3Token === "md.comp.filled-card.container.shadow-color")).toMatchObject({
    case: "filled/light/hover",
    probe: { part: "card", style: "boxShadow", shadowColour: true },
    spec: { value: "Shadow" },
  });
  expect(card.rows.find(row => row.m3Token === "md.comp.outlined-card.container.shadow-color")).toMatchObject({
    case: "outlined/light/hover",
    probe: { part: "card", style: "boxShadow", shadowColour: true },
    spec: { value: "Shadow" },
  });
  expect(card.rows.some(row => row.m3Token === "md.comp.elevated-card.container.shadow-color")).toBe(true);
  expect(card.rows.find(row => row.m3Token === "md.comp.filled-card.focus.state-layer.color")).toMatchObject({
    case: "filled/light/focus", probe: { part: "layer", style: "backgroundColor" },
  });
  expect(card.rows.find(row => row.m3Token === "md.comp.filled-card.focus.state-layer.opacity")).toMatchObject({
    case: "filled/light/focus", probe: { part: "layer", read: "opacity" },
  });
  expect(card.rows.find(row => row.m3Token === "md.comp.filled-card.focus.indicator.color")).toMatchObject({
    case: "filled/light/focus", probe: { part: "card", style: "outlineColor" },
  });
  for (const variant of ["elevated", "filled", "outlined"]) {
    expect(card.manual.some(row => row.token.endsWith("-card.icon.size"))).toBe(false);
    expect(card.rows.find(row => row.m3Token === `md.comp.${variant}-card.icon.color`)).toMatchObject({
      case: `${variant}/light/icon`, probe: { part: "icon", style: "color" }, spec: { value: "Primary" },
    });
    expect(card.rows.find(row => row.m3Token === `md.comp.${variant}-card.icon.size`)).toMatchObject({
      case: `${variant}/light/icon`, probe: { part: "icon", box: "width" }, spec: { value: "24dp" },
    });
    expect(card.rows.find(row => row.m3Token === `md.comp.${variant}-card.focus.state-layer.color`)?.probe).toEqual({ part: "layer", style: "backgroundColor" });
    expect(card.rows.find(row => row.m3Token === `md.comp.${variant}-card.focus.state-layer.opacity`)?.probe).toEqual({ part: "layer", read: "opacity" });
  }
  expect(card.rows.some(row => row.m3Token === "md.comp.filled-card.hover.state-layer.opacity")).toBe(true);
  expect(generateComponentRows("slider").rows.some(row => row.m3Token.includes(".state-layer."))).toBe(false);
  const slider = bindings.find(binding => binding.id === "slider")!.rows;
  const sliderRow = (token: string) => slider.filter(row => row.m3Token === token);
  for (const token of [
    "md.comp.slider.handle.width",
    "md.comp.slider.active.handle.width",
    "md.comp.slider.hover.handle.width",
    "md.comp.slider.focus.handle.width",
    "md.comp.slider.pressed.handle.width",
    "md.comp.slider.disabled.handle.width",
  ]) {
    expect(sliderRow(token)).toEqual([expect.objectContaining({
      probe: { part: "handleInk", style: "width" },
    })]);
  }
  expect(sliderRow("md.comp.slider.handle.height")[0]?.probe).toEqual({ part: "handleInk", box: "height" });
  for (const property of ["color", "size", "line-height", "weight", "tracking"]) {
    expect(sliderRow(`md.comp.slider.value-indicator.label.label-text.${property}`)).toEqual([expect.objectContaining({
      case: "xs/focus/light",
      probe: expect.objectContaining({ part: "bubble" }),
    })]);
  }
  const baseline = slider.filter(row => row.variant === "baseline");
  expect(baseline).toHaveLength(20);
  expect(new Set(baseline.map(row => row.m3Token)).size).toBe(20);
  for (const [token, fixtureCase, part] of [
    ["label.label-text.size", "baseline/focus/light", "bubble"],
    ["with-tick-marks.inactive.container.opacity", "baseline/rest/light", "tickStroke"],
    ["handle.elevation", "baseline/rest/light", "handleInk"],
  ] as const) {
    expect(sliderRow(`md.comp.slider.${token}`)).toEqual([expect.objectContaining({
      case: fixtureCase,
      probe: expect.objectContaining({ part }),
    })]);
  }
  for (const token of [
    "md.comp.slider.inactive.track.shape",
    "md.comp.slider.active.track.shape",
    "md.comp.slider.active.track.outer-corner.corner-size",
  ]) {
    expect(sliderRow(token)[0]?.probe).toMatchObject({ pill: true });
  }
  expect(sliderRow("md.comp.slider.xsmall.inactive.track.shape.trailing")[0]?.probe).not.toHaveProperty("pill");
  const carousel = generateComponentRows("carousel");
  for (const state of ["focus", "hover", "pressed"]) {
    for (const property of ["color", "opacity"]) {
      expect(carousel.rows.find(row => row.m3Token === `md.comp.carousel-item.${state}.state-layer.${property}`)).toMatchObject({
        case: `multi-browse/${state}`,
        probe: { part: "firstLayer" },
      });
    }
  }
  expect(carousel.manual.find(row => row.token === "md.comp.carousel-item.container.surface-tint-layer.color")?.reason)
    .toBe(`no fixture part for "surface-tint-layer" in ${JSON.stringify({ state: "rest" })}`);
  expect(generateComponentRows("tabs").notMeasurable.some(row => row.token === "md.comp.secondary-navigation-tab.container.shadow-color")).toBe(true);
});

test("chip default icon-colour cases leave conflicting toggle references declared", () => {
  const { rows, notMeasurable } = generateComponentRows("chips");
  const prefix = "md.comp.input-chip.with-leading-icon.";
  expect(rows.find(row => row.m3Token === prefix + "disabled.leading-icon.color")).toMatchObject({
    case: "input/icon/disabled", probe: { part: "leading icon", style: "color" },
  });
  expect(rows.find(row => row.m3Token === prefix + "unselected.hover.leading-icon.color")?.case).toBe("input/icon/hover");
  expect(notMeasurable.find(row => row.token === prefix + "hover.leading-icon.color")?.reason).toContain("Both explicit toggle references");
  expect(rows.some(row => row.m3Token === prefix + "disabled.leading-icon.opacity")).toBe(true);
});

test("checkbox unselected error outlines read the error box", () => {
  const { rows, notMeasurable } = generateComponentRows("checkbox");
  for (const state of ["pressed", "focus", "hover"] as const) {
    expect(rows.find(row => row.m3Token === `md.comp.checkbox.unselected.error.${state}.outline.width`)).toMatchObject({
      case: `unselected/error/${state}`, probe: { part: "icon", style: "borderTopWidth" }, spec: { value: "2dp" },
    });
    expect(notMeasurable.some(row => row.token === `md.comp.checkbox.selected.error.${state}.outline.width`)).toBe(true);
  }
});

test("fab-menu list item shadow colour reads the hover elevation", () => {
  const { rows, manual } = generateComponentRows("fab-menu");
  for (const colour of ["primary", "secondary", "tertiary"]) {
    expect(rows.find(row => row.m3Token === `md.comp.fab-menu.${colour}-container.list-item.container.shadow-color`)).toMatchObject({
      case: `${colour}/item hover`,
      probe: { part: "item 1", style: "boxShadow", shadowColour: true },
      spec: { value: "Shadow" },
    });
  }
  expect(manual.some(row => row.token.endsWith("list-item.container.shadow-color"))).toBe(false);
});

test("Search binds the placeholder's line box and decomposes its painted state blends", () => {
  const rows = bindings.find(binding => binding.id === "search")!.rows;
  for (const token of ["search-bar.supporting-text.line-height", "search-view.header.supporting-text.line-height"]) {
    expect(rows.find(row => row.m3Token === `md.comp.${token}`)).toMatchObject({
      probe: { part: "input", style: "lineHeight", requireFont: "Roboto" }, spec: { value: "24.0sp" },
    });
  }
  for (const [state, opacity, style] of [
    ["hover", 0.08, "backgroundColor"],
    ["pressed", 0.1, "paintedBackgroundColor"],
  ] as const) {
    const prefix = `md.comp.search-bar.${state}.state-layer.`;
    expect(rows.find(row => row.m3Token === prefix + "color")).toMatchObject({
      case: `probe/bar/${state}`,
      probe: { part: "container", style, blendedOver: { restCase: "probe/bar/rest", opacity } },
      spec: { value: "OnSurface" },
    });
    expect(rows.find(row => row.m3Token === prefix + "opacity")).toMatchObject({
      case: `probe/bar/${state}`,
      probe: { part: "container", read: "opacity", blendedOver: { restCase: "probe/bar/rest", layerRole: "OnSurface" } },
      spec: { value: String(opacity) },
    });
  }
});

test("state-free switch handle dimensions read both rest states and shadow-color reads thumb boxShadow", () => {
  const { manual, rows } = generateComponentRows("switch");
  for (const axis of ["width", "height"] as const) {
    expect(rows.find(row => row.m3Token === `md.comp.switch.handle.${axis}`)).toMatchObject({
      case: "unselected/rest", probe: { part: "thumb", [`${axis}Pair`]: "selected/rest" }, spec: { value: "20dp" },
    });
  }
  expect(rows.find(row => row.m3Token === "md.comp.switch.handle.shadow-color")).toMatchObject({
    case: "unselected/rest", probe: { part: "thumb", style: "boxShadow", shadowColour: true }, spec: { value: "Shadow" },
  });
  expect(manual.some(row => row.token === "md.comp.switch.handle.shadow-color")).toBe(false);
  expect(manual.some(row => row.token === "md.comp.switch.handle.elevation")).toBe(false);
  const bound = bindings.find(binding => binding.id === "switch")!.rows
    .find(row => row.m3Token === "md.comp.switch.handle.elevation");
  expect(bound).toMatchObject({
    key: "m3/switch/handle/elevation",
    case: "unselected/rest",
    probe: { part: "thumb", read: "elevation" },
    spec: { value: "Level1", section: "Tokens & specs · md.comp.switch.handle.elevation" },
  });
  expect(bindings.find(binding => binding.id === "switch")!.rows
    .filter(row => row.m3Token === "md.comp.switch.handle.elevation")).toHaveLength(1);
});
test("input chip default state-layer tokens use the equivalent unselected case", () => {
  const { rows, manual, notMeasurable } = generateComponentRows("chips");
  const prefix = "md.comp.input-chip.";
  expect(rows.find(row => row.m3Token === prefix + "pressed.state-layer.opacity")).toMatchObject({
    case: "input/pressed", probe: { part: "ripple", read: "opacity" },
  });
  expect(rows.find(row => row.m3Token === prefix + "selected.hover.state-layer.color")).toMatchObject({
    case: "input/selected/hover", probe: { part: "chip ::after", style: "backgroundColor" },
  });
  expect(rows.some(row => row.m3Token === prefix + "hover.label-text.color")).toBe(true);
  expect(notMeasurable.find(entry => entry.token === "md.comp.input-chip.outline.color")?.reason).toContain("unselected.outline.color");
  expect(manual.some(entry => entry.token === "md.comp.input-chip.outline.color")).toBe(false);
  expect(rows.find(row => row.m3Token === "md.comp.chips.focused.indicator.offset")?.probe).toEqual({
    part: "action", style: "outlineOffset",
  });
  expect(rows.find(row => row.m3Token === "md.comp.chips.input.padding.trailing")).toMatchObject({
    case: "input/rest", probe: { part: "action", style: "paddingRight" }, spec: { value: "12dp" },
  });
  expect(notMeasurable.some(entry => entry.token === "md.comp.chips.input.padding.trailing")).toBe(false);
  expect(manual.some(entry => entry.token === "md.comp.chips.input.padding.trailing")).toBe(false);
  expect(bindings.find(binding => binding.id === "chips")!.rows
    .find(row => row.m3Token === "md.comp.chips.gap.horizontal")).toMatchObject({
    case: "filter/icon/rest", probe: { part: "leading icon", relativeTo: "label", gap: "right" },
  });
  expect(bindings.find(binding => binding.id === "chips")!.rows
    .find(row => row.m3Token === "md.comp.chips.padding.vertical")).toMatchObject({
    case: "assist/rest", probe: { part: "label", inset: "top", relativeTo: "chip" },
  });
  expect(bindings.find(binding => binding.id === "chips")!.rows
    .find(row => row.m3Token === "md.comp.chips.padding.top")).toMatchObject({
    case: "assist/rest", probe: { part: "label", inset: "top", relativeTo: "chip" },
  });
  expect(bindings.find(binding => binding.id === "chips")!.rows
    .find(row => row.m3Token === "md.comp.chips.padding.bottom")).toMatchObject({
    case: "assist/rest", probe: { part: "label", inset: "bottom", relativeTo: "chip" },
  });
  expect(rows.find(row => row.m3Token === "md.comp.chips.filter.elevated.unselected.container.color")).toMatchObject({
    case: "filter/elevated/rest", probe: { part: "chip", style: "backgroundColor" }, spec: { value: "SurfaceContainerLow" },
  });
  expect(rows.find(row => row.m3Token === "md.comp.chips.unselected.state-layer.color")).toMatchObject({
    case: "filter/rest", probe: { part: "chip ::after", style: "backgroundColor" }, spec: { value: "OnSurfaceVariant" },
  });
  expect(rows.find(row => row.m3Token === "md.comp.chips.selected.state-layer.color")).toMatchObject({
    case: "filter/selected/rest", probe: { part: "chip ::after", style: "backgroundColor" }, spec: { value: "OnSecondaryContainer" },
  });
  for (const token of [
    "md.comp.chips.padding.top",
    "md.comp.chips.padding.bottom",
    "md.comp.chips.filter.elevated.unselected.container.color",
    "md.comp.chips.unselected.state-layer.color",
    "md.comp.chips.selected.state-layer.color",
    "md.comp.chips.input.padding.trailing",
  ]) {
    expect(notMeasurable.some(entry => entry.token === token)).toBe(false);
    expect(manual.some(entry => entry.token === token)).toBe(false);
  }
  expect(bindings.find(binding => binding.id === "chips")!.rows
    .find(row => row.m3Token === "md.comp.chips.label-text.type")?.probe).toMatchObject({
    part: "label", style: "fontSize", typographyRole: "LabelLarge",
  });
});

test("button spacing uses the label-only case and shadow colour needs elevation", () => {
  const { rows, manual, notMeasurable } = generateComponentRows("button");
  const prefix = "md.comp.button.";
  expect(rows.find(row => row.m3Token === prefix + "small.leading-space")?.case).toBe("filled/s/rest");
  expect(rows.find(row => row.m3Token === prefix + "small.icon-label-space")?.case).toBe("filled/s/icon rest");
  expect(rows.find(row => row.m3Token === prefix + "elevated.container.shadow-color")?.probe).toMatchObject({
    part: "root", style: "boxShadow", shadowColour: true,
  });
  expect(rows.some(row => row.m3Token === prefix + "filled.container.shadow-color")).toBe(true);
  expect(rows.find(row => row.m3Token === prefix + "label-text")).toMatchObject({
    case: "filled/s/label-role", probe: { part: "text", style: "fontSize" }, spec: { value: "LabelLarge" },
  });
  expect(rows.find(row => row.m3Token === prefix + "small.label-text")).toMatchObject({
    case: "filled/s/label-role", probe: { part: "text", style: "fontSize" }, spec: { value: "LabelLarge" },
  });
  expect(rows.find(row => row.m3Token === prefix + "xsmall.label-text")).toMatchObject({
    case: "filled/xs/label-role", probe: { part: "text", style: "fontSize" }, spec: { value: "LabelLarge" },
  });
  for (const token of ["label-text", "small.label-text", "xsmall.label-text"]) {
    expect(notMeasurable.some(row => row.token === prefix + token)).toBe(false);
    expect(manual.some(row => row.token === prefix + token)).toBe(false);
  }
});

test("icon-button colour and large default space tokens alias the matching measured rows", () => {
  const rows = bindings.find(binding => binding.id === "icon-button")!.rows;
  const aliases = new Map([
    ["md.comp.icon-button.filled.container.color", "container-colour/filled/rest"],
    ["md.comp.icon-button.filled.unselected.container.color", "container-colour/filled/unselected"],
    ["md.comp.icon-button.filled.selected.container.color", "container-colour/filled/selected"],
    ["md.comp.icon-button.tonal.container.color", "container-colour/tonal/rest"],
    ["md.comp.icon-button.tonal.unselected.container.color", "container-colour/tonal/unselected"],
    ["md.comp.icon-button.tonal.selected.container.color", "container-colour/tonal/selected"],
    ["md.comp.icon-button.outlined.selected.container.color", "container-colour/outlined/selected"],
    ["md.comp.icon-button.outlined.outline.color", "outline-colour/outlined"],
    ["md.comp.icon-button.outlined.unselected.outline.color", "outline-colour/outlined/unselected"],
    ["md.comp.icon-button.large.default.leading-space", "leading-space/l/default"],
    ["md.comp.icon-button.large.default.trailing-space", "trailing-space/l/default"],
  ]);
  const published = publishedSpecs as Record<string, { value?: string }>;
  for (const [token, key] of aliases) {
    const row = rows.find(candidate => candidate.key === key);
    expect(row?.m3Tokens).toContain(token);
    expect(published[`icon-button/${key}`]?.value).toBe(generatedTokenSpec("icon-button", token)?.value);
  }
  expect(rows.some(row => row.key.startsWith("m3/icon-button/filled/container/color"))).toBe(false);
});

test("navigation drawer container shape reads the end-edge radii", () => {
  const { rows, manual, noValue, notMeasurable } = generateComponentRows("navigation-drawer");
  expect(rows.find(row => row.m3Token === "md.comp.navigation-drawer.container.shape")).toMatchObject({
    case: "standard/light/ltr/selected/rest/0",
    spec: { value: "CornerLarge" },
    probe: {
      part: "container",
      style: "borderTopRightRadius",
      corners: ["borderTopRightRadius", "borderBottomRightRadius"],
    },
  });
  expect(generatedTokenSpec("navigation-drawer", "md.comp.navigation-drawer.container.shape")?.value).toBe("CornerLarge");
  expect(rows.find(row => row.m3Token === "md.comp.navigation-drawer.container.height")).toMatchObject({
    case: "standard/light/ltr/selected/rest/0",
    spec: { value: "100%" },
    probe: { part: "container", ratio: "height", relativeTo: "root" },
  });
  expect(notMeasurable.find(entry => entry.token === "md.comp.navigation-drawer.scrim.color")?.reason)
    .toBe("The pinned M3 token names palette leaf md.ref.palette.neutral-variant20 rather than a theme colour role.");
  expect(generateComponentRows("navigation-bar").rows.find(row => row.m3Token === "md.comp.nav-bar.container.shadow-color")).toMatchObject({
    case: "vertical/light/ltr/selected/rest/0",
    probe: { part: "container", style: "boxShadow", shadowColour: true },
    spec: { value: "Shadow" },
  });
  expect(generateComponentRows("navigation-rail").notMeasurable.find(entry =>
    entry.token === "md.comp.nav-rail.expanded.vertical.trailing-space")?.reason)
    .toBe("The published token gives 20 dp without identifying the two geometry edges it measures.");
  expect(generateComponentRows("navigation-rail").notMeasurable.find(entry =>
    entry.token === "md.comp.nav-rail.expanded.between-item-space")?.reason)
    .toBe("The pinned export gives this token only a unit (DIPS) and no value, so the measured gap has no number to compare.");
  for (const token of ["headline.font", "large-badge-label.font"]) {
    expect(manual.find(entry => entry.token === `md.comp.navigation-drawer.${token}`)?.reason)
      .toBe("font-family comparison needs a shared font contract");
  }
  for (const token of ["label-text.type", "headline.type", "large-badge-label.type"]) {
    expect(rows.some(row => row.m3Token === `md.comp.navigation-drawer.${token}`)).toBe(false);
    expect(manual.some(entry => entry.token === `md.comp.navigation-drawer.${token}`)).toBe(false);
    expect(noValue.some(entry => entry.token === `md.comp.navigation-drawer.${token}`)).toBe(true);
  }
});
test("icon-button spacing reads icon insets and pressed geometry keeps its size", () => {
  const { rows } = generateComponentRows("icon-button");
  const prefix = "md.comp.icon-button.";
  expect(rows.find(row => row.m3Token === prefix + "small.default.leading-space")).toMatchObject({
    case: "filled/s/rest", probe: { part: "icon", inset: "left", relativeTo: "root" },
  });
  expect(rows.find(row => row.m3Token === prefix + "xlarge.wide.trailing-space")).toMatchObject({
    case: "filled/xl/width wide", probe: { part: "icon", inset: "right", relativeTo: "root" },
  });
  expect(rows.find(row => row.m3Token === prefix + "medium.pressed.container.shape")?.case).toBe("filled/m/square pressed");
});

test("progress thick and shared tokens read the canvas cases", () => {
  const rows = bindings.find(binding => binding.id === "progress")!.rows;
  const row = (token: string) => rows.find(entry => entry.m3Token === token || entry.m3Tokens?.includes(token));
  const prefix = "md.comp.progress-indicator.";
  const canvas = (style: string) => ({ part: "canvas", style: `--conformance-${style}` });
  expect(row(prefix + "active-indicator.thickness")).toMatchObject({
    case: "linear/flat/half/light", probe: canvas("activeThickness"), spec: { value: "4dp" },
  });
  expect(row(prefix + "track.thickness")).toMatchObject({
    case: "linear/flat/half/light", probe: canvas("trackThickness"), spec: { value: "4dp" },
  });
  expect(row(prefix + "stop-indicator.size")).toMatchObject({
    case: "linear/flat/half/light", probe: canvas("stopSize"), spec: { value: "4dp" },
  });
  expect(row(prefix + "active-indicator-track-space")).toMatchObject({
    case: "linear/flat/half/light", probe: canvas("trackGap"), spec: { value: "4dp" },
  });
  expect(row(prefix + "linear.thick.height")).toMatchObject({
    case: "linear/flat/thick-example", probe: { part: "canvas", box: "height" }, spec: { value: "8dp" },
  });
  expect(row(prefix + "linear.thick.with-wave.height")).toMatchObject({
    case: "linear/wavy/thick-example", probe: { part: "canvas", box: "height" }, spec: { value: "14dp" },
  });
  expect(row(prefix + "linear.thick.active-indicator.thickness")).toMatchObject({
    case: "linear/flat/thick-example", probe: canvas("activeThickness"), spec: { value: "8dp" },
  });
  expect(row(prefix + "linear.thick.track.thickness")).toMatchObject({
    case: "linear/flat/thick-example", probe: canvas("trackThickness"), spec: { value: "8dp" },
  });
  expect(row(prefix + "linear.thick.stop-indicator.size")).toMatchObject({
    case: "linear/flat/thick-example", probe: canvas("stopSize"), spec: { value: "4dp" },
  });
  expect(row(prefix + "linear.thick.track-active-indicator-space")).toMatchObject({
    case: "linear/flat/thick-example", probe: canvas("trackGap"), spec: { value: "4dp" },
  });
  expect(row(prefix + "linear.thick.stop-indicator.trailing-space")).toMatchObject({
    case: "linear/flat/thick-example", probe: canvas("stopTrailing"), spec: { value: "2dp" },
  });
  expect(row(prefix + "circular.thick.size")).toMatchObject({
    case: "circular/flat/thick-size", probe: { part: "canvas", box: "height" }, spec: { value: "52dp" },
  });
  expect(row(prefix + "circular.thick.active-indicator.thickness")).toMatchObject({
    case: "circular/flat/thick-example", probe: canvas("activeThickness"), spec: { value: "8dp" },
  });
  expect(row(prefix + "circular.thick.track.thickness")).toMatchObject({
    case: "circular/flat/thick-example", probe: canvas("trackThickness"), spec: { value: "8dp" },
  });
  expect(row(prefix + "circular.thick.track-active-indicator-space")).toMatchObject({
    case: "circular/flat/thick-example", probe: canvas("trackGap"), spec: { value: "4dp" },
  });
});

test("tab tail tokens bind the label fonts or stay unresolved", () => {
  const tabs = generateComponentRows("tabs");
  const tabRows = bindings.find(binding => binding.id === "tabs")!.rows;
  expect(tabRows.find(row => row.m3Token === "md.comp.primary-navigation-tab.with-label-text.label-text.font")).toMatchObject({
    case: "primary-text/light/ltr/selected/rest/0",
    probe: { part: "label", style: "fontFamily" },
    spec: { value: "Google Sans Text" },
  });
  expect(tabRows.find(row => row.m3Token === "md.comp.secondary-navigation-tab.label-text.font")).toMatchObject({
    case: "secondary-text/light/ltr/selected/rest/0",
    probe: { part: "label", style: "fontFamily" },
    spec: { value: "Google Sans Text" },
  });
  expect(tabs.notMeasurable.some(row => row.token === "md.comp.secondary-navigation-tab.container.shadow-color")).toBe(true);
  for (const token of [
    "md.comp.primary-navigation-tab.with-label-text.label-text.type",
    "md.comp.secondary-navigation-tab.label-text.type",
    "md.comp.primary-navigation-tab.active-indicator.shape",
  ]) {
    expect(tabs.manual.some(row => row.token === token)).toBe(false);
    expect(tabs.noValue.find(row => row.token === token)?.reason).toBe("no resolved M3 value");
    expect(tabs.rows.some(row => row.m3Token === token)).toBe(false);
  }
});
