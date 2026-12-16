#!/usr/bin/env bun
// scripts/conformance/extended-fab.ts
/**
 * The "ours" column of the extended-FAB conformance table: the harness runs
 * these cases on origin/main and prints the JSON the table is written from.
 * The fixture asserts itself: every part a row names must be found with a box.
 *
 *   bun run scripts/conformance/extended-fab.ts            # every case
 *   bun run scripts/conformance/extended-fab.ts medium     # rows whose id matches
 *
 * Compose is the other column: `COMPOSE_TOKENS_DIR=.compose-tokens-41.1.19
 * bun run scripts/conformance/compose-tokens.ts --only=ExtendedFabSmallTokens,…`.
 */
import { compileString } from "sass";
import { sassOptions } from "../build-styles";
import { assertFixture, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";
import type { StateProbe } from "./state-driver";

// The shipped component sheets keep literal type values; the opt-in
// typescale-token profile is where the LabelLarge role declaration is visible
// (components may not read --mtrl-sys-typescale-* in the default sheet).
const baselineRoleCss = compileString(
  '@use "config" with ($typescale-tokens: true);\n@use "components/extended-fab";',
  sassOptions(),
).css;

const SIZES = ["small", "medium", "large"] as const;
const VARIANTS = ["primary-container", "secondary-container", "tertiary-container", "primary", "secondary", "tertiary"] as const;

const parts = [
  { name: "root", selector: ".mtrl-extended-fab" },
  { name: "icon", selector: ".mtrl-extended-fab__icon" },
  { name: "text", selector: ".mtrl-extended-fab__text", roleDeclarations: true },
  { name: "state layer", selector: ".mtrl-extended-fab", pseudo: "::before" as const },
];
const rippleWave = { name: "ripple wave", selector: ".mtrl-ripple-wave" };

const properties = [
  "height", "width", "minWidth", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom",
  "gap", "columnGap",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "backgroundColor", "color", "boxShadow",
  "outlineStyle", "outlineWidth", "outlineColor", "outlineOffset",
  "fontFamily", "fontSize", "lineHeight", "fontWeight", "letterSpacing",
  "opacity", "content", "display",
];

type MountOptions = { variant?: string; size?: string; disabled?: boolean; emphasis?: "lowered" };

/** Each themed page mounts its own icon. */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const options = (config ?? {}) as MountOptions;
  const create = mtrl.createExtendedFab as unknown as (settings: Record<string, unknown>) => { element: HTMLElement; lower(): void };
  const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`;
  const settings: Record<string, unknown> = { icon, text: "Create", ariaLabel: "Create" };
  for (const key of ["variant", "size", "disabled"] as const) {
    if (options[key] !== undefined) settings[key] = options[key];
  }
  const fab = create(settings);
  host.append(fab.element);
  if (options.emphasis === "lowered") fab.lower();
};

const cases: Case[] = [];

// The three sizes, with the label's type in each, plus the box's own shadow
// reading at rest (the elevation tokens name that shadow).
const restProbe: StateProbe = {
  target: { selector: ".mtrl-extended-fab" },
  elevation: "root",
};
for (const size of SIZES) {
  cases.push({ id: `size/${size}/rest`, mount, config: { size }, parts, properties, stateProbe: restProbe });
}
// Baseline extended FAB (not recommended in Expressive): 56dp height,
// LabelLarge typography, 12dp icon-label gap, 16dp leading / 20dp trailing padding.
cases.push({ id: "size/baseline/rest", mount, config: { size: "baseline" }, parts, properties, stateProbe: restProbe });
for (const variant of ["primary", "secondary", "tertiary"] as const) {
  cases.push({ id: `${variant}/baseline/rest`, mount, config: { variant, size: "baseline" }, parts, properties });
}

// Disabled, at every size: the control is really disabled and the layer and
// shadow are read through the same probe.
const disabledProbe: StateProbe = {
  target: { selector: ".mtrl-extended-fab" },
  layer: { part: "state layer" },
  elevation: "root",
};
for (const size of SIZES) {
  cases.push({
    id: `primary-container/${size}/disabled`,
    state: "disabled",
    mount,
    config: { variant: "primary-container", size, disabled: true },
    parts,
    properties,
    stateProbe: disabledProbe,
  });
}

// The six colour styles, light and dark.
for (const variant of VARIANTS) {
  cases.push({ id: `${variant}/small/rest`, mount, config: { variant }, parts, properties });
  cases.push({ id: `${variant}/small/dark`, scheme: "dark", mount, config: { variant }, parts, properties });
}

// Every active-spine variant at the two larger sizes, so a variant-by-size
// pair that changed would show in its own row.
for (const variant of VARIANTS) {
  for (const size of ["medium", "large"] as const) {
    cases.push({ id: `${variant}/${size}/rest`, mount, config: { variant, size }, parts, properties });
  }
}

// States on the default style: the layer's own opacity and the elevation step.
// The root is the pressable control; its ::before is the state layer and its
// own shadow carries the elevation. Press draws its ripple on the wave part.
const stateProbe: StateProbe = {
  target: { selector: ".mtrl-extended-fab" },
  layer: { part: "state layer" },
  elevation: "root",
};
const pressedProbe: StateProbe = {
  ...stateProbe,
  marker: { selector: ".mtrl-extended-fab .mtrl-ripple-wave" },
  layer: { part: "ripple wave" },
};
for (const state of ["hover", "focus", "pressed"] as const) {
  cases.push({
    id: `primary-container/small/${state}`,
    state,
    mount,
    config: { variant: "primary-container" },
    parts: state === "pressed" ? [...parts, rippleWave] : parts,
    properties,
    stateProbe: state === "pressed" ? pressedProbe : stateProbe,
  });
}
// The colour-state cases the generator routes for every other variant: the
// steady state layer on hover and focus, and the held ripple wave on press.
for (const variant of ["primary", "secondary", "tertiary", "secondary-container", "tertiary-container"] as const) {
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({
      id: `${variant}/small/${state}`,
      state,
      mount,
      config: { variant },
      parts: state === "pressed" ? [...parts, rippleWave] : parts,
      properties,
      stateProbe: state === "pressed" ? pressedProbe : stateProbe,
    });
  }
}

// Lowered elevation is a method on the control, not a colour. The twelve
// primary, secondary and tertiary lowered tokens read this ladder.
for (const variant of ["primary", "secondary", "tertiary"] as const) {
  for (const state of ["rest", "hover", "focus", "pressed"] as const) {
    cases.push({
      id: `${variant}/lowered/${state}`,
      mount,
      config: { variant, emphasis: "lowered" },
      state,
      parts: state === "pressed" ? [...parts, rippleWave] : parts,
      properties,
      stateProbe: {
        ...(state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe),
        marker: state === "pressed" ? pressedProbe.marker : { selector: ".mtrl-extended-fab--lowered" },
      },
    });
  }
}

cases.push({
  id: "primary-container/small/pressed (ripple wave)",
  state: "pressed",
  mount,
  config: { variant: "primary-container" },
  parts: [
    { name: "root", selector: ".mtrl-extended-fab" },
    { name: "icon", selector: ".mtrl-extended-fab__icon" },
    { name: "text", selector: ".mtrl-extended-fab__text", roleDeclarations: true },
    rippleWave,
  ],
  properties: ["opacity", "backgroundColor", "width", "height"],
});

// The focus ring: the sheet draws its own outline at the focus state.
cases.push({
  id: "primary-container/small/focus ring",
  state: "focus",
  mount,
  config: { variant: "primary-container" },
  parts: [{ name: "root", selector: ".mtrl-extended-fab" }, { name: "icon", selector: ".mtrl-extended-fab__icon" }],
  properties: ["outlineStyle", "outlineWidth", "outlineColor", "outlineOffset"],
});

// The box at the larger sizes under a state, so a size change would show.
for (const size of ["medium", "large"] as const) {
  cases.push({ id: `primary-container/${size}/hover`, state: "hover", mount, config: { variant: "primary-container", size }, parts, properties });
}

// Surface color style with the expressive small size: size and variant stay
// independently configurable (#1154).
const surfaceParts = [...parts, { name: "label-text", selector: ".mtrl-extended-fab__text" }];
const surface = { variant: "surface", size: "small" };
for (const state of ["rest", "hover", "focus-visible", "pressed"] as const) {
  cases.push({
    id: `surface/small/${state}`, mount, config: surface, state, properties,
    parts: state === "pressed" ? [...surfaceParts, rippleWave] : surfaceParts,
    stateProbe: state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe,
  });
}
for (const state of ["rest", "hover", "focus-visible", "pressed"] as const) {
  cases.push({
    id: `surface/small/lowered/${state}`, mount, config: { ...surface, emphasis: "lowered" }, state,
    parts: state === "pressed" ? [...surfaceParts, rippleWave] : surfaceParts, properties,
    stateProbe: {
      ...(state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe),
      marker: state === "pressed" ? pressedProbe.marker : { selector: ".mtrl-extended-fab--lowered" },
    },
  });
}

// Baseline Surface color style (#1154): the surface tokens name the baseline
// extended FAB geometry and LabelLarge typography, witnessed at size: "baseline".
const surfaceBaseline = { variant: "surface", size: "baseline" };
for (const state of ["rest", "hover", "focus", "pressed"] as const) {
  cases.push({
    id: `surface/baseline/${state}`, mount, config: surfaceBaseline, state,
    parts: state === "pressed" ? [...parts, rippleWave] : parts, properties,
    stateProbe: state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe,
  });
}
for (const state of ["rest", "hover", "focus", "pressed"] as const) {
  cases.push({
    id: `surface/baseline/lowered/${state}`, mount, config: { ...surfaceBaseline, emphasis: "lowered" }, state,
    parts: state === "pressed" ? [...parts, rippleWave] : parts, properties,
    stateProbe: {
      ...(state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe),
      marker: state === "pressed" ? pressedProbe.marker : { selector: ".mtrl-extended-fab--lowered" },
    },
  });
}

// Branded style (#1126): Surface Container High rest / Surface Container Low
// lowered, 36px icon, LabelLarge label, on-surface label at rest with primary
// label and state layers on interaction.
const branded = { variant: "branded", size: "small" };
for (const state of ["rest", "hover", "focus", "pressed"] as const) {
  cases.push({
    id: `branded/small/${state}`, mount, config: branded, state, properties,
    parts: state === "pressed" ? [...parts, rippleWave] : parts,
    stateProbe: state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe,
  });
}
for (const state of ["rest", "hover", "focus", "pressed"] as const) {
  cases.push({
    id: `branded/small/lowered/${state}`, mount, config: { ...branded, emphasis: "lowered" }, state, properties,
    parts: state === "pressed" ? [...parts, rippleWave] : parts,
    stateProbe: {
      ...(state === "pressed" ? pressedProbe : state === "rest" ? restProbe : stateProbe),
      marker: state === "pressed" ? pressedProbe.marker : { selector: ".mtrl-extended-fab--lowered" },
    },
  });
}

for (const testCase of cases) {
  if (testCase.id.includes("/baseline")) testCase.styles = baselineRoleCss;
}
const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "extended-fab", engine });
try {
  const rows = await harness.measure(chosen);
  assertFixture(rows);
  console.log(JSON.stringify({ component: "extended-fab", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
