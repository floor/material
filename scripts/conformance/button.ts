#!/usr/bin/env bun
// scripts/conformance/button.ts
/**
 * The "ours" column of the button conformance table: the harness runs these
 * cases on origin/main and prints the JSON the table is written from.
 *
 *   bun run scripts/conformance/button.ts            # every case
 *   bun run scripts/conformance/button.ts density    # rows whose id matches
 *
 * Compose is the other column: `COMPOSE_TOKENS_DIR=.compose-tokens-41.1.19
 * bun run scripts/conformance/compose-tokens.ts --only=ButtonMediumTokens,…
 */
import { compileString } from "sass";
import { sassOptions } from "../build-styles";
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";

// The shipped component sheets keep literal type values; the opt-in
// typescale-token profile is where the LabelLarge role declaration is visible
// (components may not read --mtrl-sys-typescale-* in the default sheet).
const labelRoleCss = compileString(
  '@use "config" with ($typescale-tokens: true);\n@use "components/button";',
  sassOptions(),
).css;

const SIZES = ["xs", "s", "m", "l", "xl"] as const;
const VARIANTS = ["filled", "tonal", "outlined", "elevated", "text"] as const;
const STATES = ["hover", "focus", "pressed", "disabled"] as const;
const toggleVariants = VARIANTS.filter(variant => variant !== "text");

/** The star the icon cases draw: a 1em glyph that scales with the icon box. */
const ICON = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`;

const parts = [
  { name: "root", selector: ".mtrl-button" },
  { name: "text", selector: ".mtrl-button__text" },
  // The grammar part the label-text tokens name; the same node as text.
  { name: "label-text", selector: ".mtrl-button__text" },
  { name: "icon", selector: ".mtrl-button__icon" },
  { name: "state layer", selector: ".mtrl-button", pseudo: "::before" as const },
];
const rippleWave = { name: "ripple wave", selector: ".mtrl-ripple-wave" };
const stateSelectors = { hover: ":hover", focus: ":focus-visible", pressed: ":active", disabled: ":disabled" };
const stateParts = (state: typeof STATES[number]) => [
  ...parts,
  { name: "verifiedState", selector: `.mtrl-button${stateSelectors[state]}` },
  ...(state === "pressed" ? [rippleWave] : []),
];

type MountOptions = {
  variant?: string;
  size?: string;
  shape?: string;
  disabled?: boolean;
  icon?: string;
  toggle?: boolean;
  selected?: boolean;
};

/**
 * One mount for every case, taking its options as the case's data: a closure
 * cannot cross into the page.
 */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { variant, size, shape, disabled, icon, toggle, selected } = (config ?? {}) as MountOptions;
  const create = mtrl.createButton as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  const button = create({ text: "Button", variant, size, shape, disabled, icon, toggle, selected });
  if (toggle && button.element.getAttribute("aria-pressed") !== String(selected ?? false)) {
    throw new Error("The toggle did not mount in the requested selection state");
  }
  host.append(button.element);
};

const cases: Case[] = [];

// Every variant at every size, at rest.
for (const variant of VARIANTS) {
  for (const size of SIZES) {
    // Declare the existing round default so the probe can distinguish it
    // from the square fixture without changing the rendered button.
    cases.push({ id: `${variant}/${size}/rest`, mount, config: { variant, size, shape: "round" }, parts });
  }
}

// LabelLarge and TitleSmall share identical metrics (14px / 500 / 20px / 0.1px);
// compile xs and s with $typescale-tokens: true so the authored LabelLarge
// declaration on .mtrl-button (inherited by .mtrl-button__text) resolves the tie.
for (const size of ["xs", "s"] as const) {
  cases.push({
    id: `filled/${size}/label-role`,
    mount,
    config: { variant: "filled", size, shape: "round" },
    styles: labelRoleCss,
    parts: [{ name: "text", selector: ".mtrl-button", roleDeclarations: true }],
  });
}

// The square shape's corner per size (m3.material.io corner sizes table).
for (const size of SIZES) {
  cases.push({
    id: `filled/${size}/square rest`,
    mount,
    config: { variant: "filled", size, shape: "square" },
    parts: [{ name: "root", selector: ".mtrl-button" }],
    properties: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius", "height"],
  });
}

// The active variants all have label-only and icon-bearing interaction cases.
for (const variant of VARIANTS) {
  for (const size of SIZES) {
    cases.push({ id: `${variant}/${size}/icon rest`, mount, config: { variant, size, icon: ICON }, parts });
    for (const state of STATES) {
      const config = { variant, size, disabled: state === "disabled" };
      cases.push({
        id: `${variant}/${size}/${state}`,
        state,
        mount,
        config,
        parts: stateParts(state),
      }, {
        id: `${variant}/${size}/icon ${state}`,
        state,
        mount,
        config: { ...config, icon: ICON },
        parts: stateParts(state),
      });
    }
  }
}

// The held ripple wave paints the pressed state layer.
cases.push({
  id: "filled/m/pressed (ripple wave)",
  state: "pressed",
  mount,
  config: { variant: "filled", size: "m" },
  parts: [{ name: "root", selector: ".mtrl-button" }, rippleWave],
  properties: ["opacity", "backgroundColor", "width", "height"],
});

// The 48 dp touch target: the ::after overlay at xs and s.
for (const size of ["xs", "s", "m"] as const) {
  cases.push({
    id: `filled/${size}/touch target`,
    mount,
    config: { variant: "filled", size },
    parts: [{ name: "root", selector: ".mtrl-button" }, { name: "hit area", selector: ".mtrl-button", pseudo: "::after" as const }],
    properties: ["content", "height", "top", "bottom", "insetTop", "insetBottom", "transform"],
  });
}

// Density: M3's scale is 0, −1, −2, −3, four dp a step. Small starts at 40.
for (const size of ["xs", "s", "m"] as const) {
  for (const density of [0, -1, -2, -3]) {
    cases.push({
      id: `filled/${size}/density ${density}`, density, mount, config: { variant: "filled", size },
      parts: parts.map(part => part.name === "root" && size === "s" ? { ...part, centredHitHeight: true } : part),
    });
  }
}

// Read the resting selected shape for each size and starting shape.
for (const size of SIZES) {
  for (const shape of ["round", "square"] as const) {
    cases.push({
      id: `filled/${size}/selected (${shape} toggle)`,
      mount,
      config: { variant: "filled", shape, size, toggle: true, selected: true },
      parts: [{ name: "root", selector: ".mtrl-button" }],
      properties: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius", "height"],
    });
  }
}

// Selection is set at mount. Only the outlined set names disabled selection paint.
for (const variant of toggleVariants) {
  for (const size of SIZES) {
    for (const selected of [false, true]) {
      const id = `${variant}/${size}/${selected ? "selected" : "unselected"} toggle`;
      const config = { variant, size, icon: ICON, toggle: true, selected };
      cases.push({ id: `${id} rest`, mount, config, parts });
      for (const state of STATES) {
        if (state === "disabled" && variant !== "outlined") continue;
        cases.push({
          id: `${id} ${state}`,
          state,
          mount,
          config: { ...config, disabled: state === "disabled" },
          parts: stateParts(state),
        });
      }
    }
  }
}

// The colour tokens share one case per variant, selection and interaction.
// Keep the reviewed cases above, and name the painted parts for the probe.
const probeRoot = ".mtrl-button";
for (const variant of toggleVariants) {
  for (const selected of [false, true]) {
    const selection = selected ? "selected" : "unselected";
    for (const state of ["rest", ...STATES] as const) {
      if (state === "disabled" && variant !== "outlined") continue;
      cases.push({
        id: `probe/toggle/${variant}/${selection}/${state}`,
        state,
        mount,
        config: { variant, size: "m", icon: ICON, toggle: true, selected, disabled: state === "disabled" },
        parts: [
          { name: "container", selector: probeRoot },
          { name: "label-text", selector: `${probeRoot}__text` },
          { name: "icon", selector: `${probeRoot}__icon` },
          state === "pressed" ? { ...rippleWave, name: "state-layer" }
            : { name: "state-layer", selector: probeRoot, pseudo: "::before" },
        ],
        stateProbe: { target: { selector: probeRoot }, selection },
      });
    }
  }
}

// Colours: the five variants' container and label, light and dark.
for (const variant of VARIANTS) {
  cases.push({ id: `${variant}/m/dark`, scheme: "dark", mount, config: { variant, size: "m" }, parts });
}
cases.push({ id: "outlined/m/rest (border)", mount, config: { variant: "outlined", size: "m" }, parts,
  properties: ["height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "color"] });
cases.push({ id: "elevated/m/rest (shadow)", mount, config: { variant: "elevated", size: "m" }, parts,
  properties: ["height", "boxShadow", "backgroundColor"] });
cases.push({ id: "elevated/m/hover (shadow)", state: "hover", mount, config: { variant: "elevated", size: "m" }, parts,
  properties: ["height", "boxShadow", "backgroundColor"] });

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "button", engine });
try {
  const rows = await harness.measure(chosen);
  console.log(JSON.stringify({ component: "button", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
