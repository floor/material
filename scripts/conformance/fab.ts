#!/usr/bin/env bun
// scripts/conformance/fab.ts
/**
 * The "ours" column of the FAB conformance table: the harness runs these cases
 * on origin/main and prints the JSON the table is written from. The fixture
 * asserts itself: every part a row names must be found with a box.
 *
 *   bun run scripts/conformance/fab.ts            # every case
 *   bun run scripts/conformance/fab.ts large      # rows whose id matches
 *
 * Compose is the other column: `COMPOSE_TOKENS_DIR=.compose-tokens-41.1.19
 * bun run scripts/conformance/compose-tokens.ts --only=FabBaselineTokens,…`.
 */
import { assertFixture, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";
import type { StateProbe } from "./state-driver";

const SIZES = ["small", "default", "medium", "large"] as const;
const VARIANTS = ["primary-container", "secondary-container", "tertiary-container", "primary", "secondary", "tertiary", "surface"] as const;

const parts = [
  { name: "root", selector: ".mtrl-fab" },
  { name: "icon", selector: ".mtrl-fab__icon" },
  { name: "state layer", selector: ".mtrl-fab", pseudo: "::before" as const },
];
const rippleWave = { name: "ripple wave", selector: ".mtrl-ripple-wave" };

const properties = [
  "height", "width", "minWidth", "maxWidth", "paddingLeft", "paddingRight", "gap", "columnGap",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "backgroundColor", "color", "boxShadow", "outlineStyle", "outlineWidth", "outlineColor", "outlineOffset",
  // The state layer is the ::before the hover, focus and pressed rules draw.
  "opacity", "content", "display",
];

type MountOptions = { variant?: string; size?: string; emphasis?: "lowered" };

/** Each themed page mounts its own icon. */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const options = (config ?? {}) as MountOptions;
  const create = mtrl.createFab as unknown as (settings: Record<string, unknown>) => { element: HTMLElement; lower(): void };
  const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`;
  const settings: Record<string, unknown> = { icon, ariaLabel: "Create" };
  for (const key of ["variant", "size"] as const) {
    if (options[key] !== undefined) settings[key] = options[key];
  }
  const fab = create(settings);
  host.append(fab.element);
  if (options.emphasis === "lowered") fab.lower();
};

const cases: Case[] = [];

// The three sizes.
for (const size of SIZES) {
  cases.push({ id: `size/${size}/rest`, mount, config: { size }, parts, properties });
}

// The six colour styles, light and dark.
for (const variant of VARIANTS) {
  cases.push({ id: `${variant}/default/rest`, mount, config: { variant }, parts, properties });
  cases.push({ id: `${variant}/default/dark`, scheme: "dark", mount, config: { variant }, parts, properties });
}

// States on the default style: the 8 % hover, 10 % focus and 10 % pressed
// layers, and the hover elevation step the m3 states section names.
for (const state of ["hover", "focus", "pressed"] as const) {
  cases.push({
    id: `primary-container/default/${state}`, state, mount, config: { variant: "primary-container" },
    parts: state === "pressed" ? [...parts, rippleWave] : parts, properties,
  });
}
// The colour-state cases the generator routes for every other variant: the
// steady state layer on hover and focus, and the held ripple wave on press.
const stateProbe: StateProbe = {
  target: { selector: ".mtrl-fab" },
  layer: { part: "state layer" },
};
const pressedProbe: StateProbe = {
  ...stateProbe,
  marker: { selector: ".mtrl-fab .mtrl-ripple-wave" },
  layer: { part: "ripple wave" },
};
for (const variant of ["primary", "secondary", "tertiary", "secondary-container", "tertiary-container", "surface"] as const) {
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({
      id: `${variant}/default/${state}`,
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
for (const variant of ["primary", "secondary", "tertiary", "surface"] as const) {
  cases.push({
    id: `${variant}/lowered/rest`,
    mount,
    config: { variant, emphasis: "lowered" },
    parts,
    properties,
  });
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({
      id: `${variant}/lowered/${state}`,
      state,
      mount,
      config: { variant, emphasis: "lowered" },
      parts: state === "pressed" ? [...parts, rippleWave] : parts,
      properties,
      stateProbe: state === "pressed" ? pressedProbe : stateProbe,
    });
  }
}

// The branded set (#1125): Surface Container High at rest, Surface Container
// Low lowered, primary state layers over the base elevation ladder. The set
// specifies no icon colour token, so the icon artwork keeps its own paint.
cases.push({ id: "branded/default/rest", mount, config: { variant: "branded" }, parts, properties });
cases.push({ id: "branded/default/dark", scheme: "dark", mount, config: { variant: "branded" }, parts, properties });
for (const state of ["hover", "focus", "pressed"] as const) {
  cases.push({
    id: `branded/default/${state}`,
    state,
    mount,
    config: { variant: "branded" },
    parts: state === "pressed" ? [...parts, rippleWave] : parts,
    properties,
    stateProbe: state === "pressed" ? pressedProbe : stateProbe,
  });
}
cases.push({ id: "branded/lowered/rest", mount, config: { variant: "branded", emphasis: "lowered" }, parts, properties });
for (const state of ["hover", "focus", "pressed"] as const) {
  cases.push({
    id: `branded/lowered/${state}`,
    state,
    mount,
    config: { variant: "branded", emphasis: "lowered" },
    parts: state === "pressed" ? [...parts, rippleWave] : parts,
    properties,
    stateProbe: state === "pressed" ? pressedProbe : stateProbe,
  });
}

cases.push({
  id: "primary-container/default/pressed (ripple wave)",
  state: "pressed",
  mount,
  config: { variant: "primary-container" },
  parts: [{ name: "root", selector: ".mtrl-fab" }, { name: "icon", selector: ".mtrl-fab__icon" }, rippleWave],
  properties: ["opacity", "backgroundColor", "width", "height"],
});

// Every size in each state that changes a box: hover and focus keep the size,
// the press does too; the rows exist so a size change would show.
for (const size of ["medium", "large"] as const) {
  cases.push({ id: `primary-container/${size}/hover`, state: "hover", mount, config: { variant: "primary-container", size }, parts, properties });
  cases.push({ id: `primary-container/${size}/pressed`, state: "pressed", mount, config: { variant: "primary-container", size }, parts, properties });
}

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "fab", engine });
try {
  const rows = await harness.measure(chosen);
  assertFixture(rows);
  console.log(JSON.stringify({ component: "fab", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
