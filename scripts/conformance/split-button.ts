#!/usr/bin/env bun
// scripts/conformance/split-button.ts
/**
 * The "ours" column of the split-button conformance table: the harness runs
 * these cases on origin/main and prints the JSON the table is written from.
 *
 *   bun run scripts/conformance/split-button.ts            # every case
 *   bun run scripts/conformance/split-button.ts filled     # rows whose id matches
 *
 * Compose is the other column: `bun run scripts/conformance/compose-tokens.ts --only=SplitButtonMediumTokens`.
 */
import { CONFORMANCE_PROPERTIES, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case, type Part } from "./measure";

const SIZES = ["xs", "s", "m", "l", "xl"] as const;
const VARIANTS = ["filled", "tonal", "outlined", "elevated"] as const;

const leading = ".mtrl-split-button__leading";
const trailing = ".mtrl-split-button__trailing";

const parts: Part[] = [
  { name: "root", selector: ".mtrl-split-button" },
  { name: "leading", selector: leading },
  { name: "trailing", selector: trailing },
  { name: "chevron", selector: ".mtrl-split-button__chevron" },
  { name: "leading state layer", selector: leading, pseudo: "::before" },
];

const iconParts: Part[] = [
  ...parts,
  { name: "leading label", selector: `${leading} .mtrl-button__text` },
  { name: "leading icon", selector: `${leading} .mtrl-icon` },
  { name: "trailing state layer", selector: trailing, pseudo: "::before" },
];

type MountOptions = {
  variant?: string;
  size?: string;
  disabled?: boolean;
  icon?: string;
  expanded?: boolean;
  externalMenu?: boolean;
};

const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 10h16v4H4z"/></svg>';

/**
 * One mount for every case, taking its options as the case's data: the
 * factory's visible text is its content, and a closure cannot cross into the
 * page.
 */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { variant, size, disabled, icon, expanded, externalMenu } = (config ?? {}) as MountOptions;
  const create = mtrl.createSplitButton as unknown as (settings: Record<string, unknown>) => { element: HTMLElement; expand(): void };
  // The new icon cases can open a menu on press release. Keep it inside the mount.
  const button = create({
    text: "Split", variant, size, disabled, icon,
    layer: icon ? "top" : undefined,
    items: externalMenu ? undefined : [{ text: "One" }, { text: "Two" }],
  });
  host.append(button.element);
  if (expanded) button.expand();
};

const cases: Case[] = [];

for (const variant of VARIANTS) {
  for (const size of SIZES) {
    cases.push({ id: `${variant}/${size}/rest`, mount, config: { variant, size }, parts });
    const config = { variant, size, icon };
    cases.push({ id: `${variant}/${size}/icon rest`, mount, config, parts: iconParts });
    cases.push({
      id: `${variant}/${size}/selected (trailing)`,
      mount,
      config: { ...config, expanded: true },
      parts: [...iconParts, { name: "verifiedState", selector: `${trailing}[aria-expanded="true"]` }],
      properties: [...CONFORMANCE_PROPERTIES, "backgroundImage", "--mtrl-split-button-selected-opacity"],
    });
    cases.push({
      id: `${variant}/${size}/disabled (icon)`,
      state: "disabled",
      mount,
      config: { ...config, disabled: true },
      stateProbe: {
        target: { selector: leading },
        selectionMarker: { selector: `${trailing}:disabled[aria-expanded="false"]` },
        elevation: "leading",
      },
      parts: iconParts,
    });
  }
}

// An outlined trailing action can stay expanded when disabled. Use the same
// external-menu mode as the selected interaction cases.
cases.push({
  id: "outlined/m/disabled (selected trailing)",
  state: "disabled",
  mount,
  config: { variant: "outlined", size: "m", icon, disabled: true, expanded: true, externalMenu: true },
  stateProbe: {
    target: { selector: trailing },
    selectionMarker: { selector: `${trailing}[aria-expanded="true"]` },
  },
  parts: iconParts,
});

for (const state of ["hover", "focus", "pressed"] as const) {
  for (const size of ["xs", "s", "m", "l", "xl"] as const) {
    cases.push({ id: `filled/${size}/${state} (leading)`, state, mount, config: { variant: "filled", size }, parts });
  }
}

const stateSelectors = { hover: ":hover", focus: ":focus-visible", pressed: ":active" } as const;
for (const variant of VARIANTS) {
  for (const size of SIZES) {
    for (const state of ["hover", "focus", "pressed"] as const) {
      for (const half of ["leading", "trailing"] as const) {
        const selector = half === "leading" ? leading : trailing;
        cases.push({
          id: `${variant}/${size}/${state} (${half} icon)`,
          state,
          mount,
          config: { variant, size, icon },
          focusTarget: selector,
          parts: [
            { name: half, selector }, ...iconParts.filter(part => part.name !== half),
            { name: "verifiedState", selector: selector + stateSelectors[state] },
            ...(state === "pressed" ? [{ name: "ripple wave", selector: `${selector} .mtrl-ripple-wave` }] : []),
          ],
        });
      }
    }
  }
}

// Use the public external-menu mode so the expanded trigger can take keyboard
// and pointer input while its menu surface is outside the measurement.
for (const variant of VARIANTS) {
  for (const size of SIZES) {
    for (const selection of ["unselected", "selected"] as const) {
      const expanded = selection === "selected";
      const selectionMarker = { selector: `${trailing}[aria-expanded="${expanded}"]` };
      for (const [half, selector] of [["leading", leading], ["trailing", trailing]] as const) {
        for (const state of ["rest", "hover", "focus-visible", "pressed"] as const) {
          const layer = state === "pressed" ? "ripple wave" : `${half} state layer`;
          const ripple = `${selector} .mtrl-ripple-wave`;
          cases.push({
            id: `${variant}/${size}/${state} (${selection} ${half})`,
            state,
            mount,
            config: { variant, size, icon, expanded, externalMenu: true },
            stateProbe: {
              target: { selector },
              selectionMarker,
              ...(state === "pressed" ? { marker: { selector: ripple } } : {}),
              ...(state !== "rest" ? { layer: { part: layer } } : {}),
            },
            parts: [
              ...iconParts,
              ...(state === "pressed" ? [{ name: layer, selector: ripple }] : []),
            ],
          });
        }
      }
    }
  }
}

for (const density of [0, -1, -2, -3]) {
  cases.push({ id: `filled/m/density ${density}`, density, mount, config: { variant: "filled", size: "m" }, parts });
}

for (const size of ["xs", "s"]) {
  cases.push({
    id: `filled/${size}/hit target`,
    mount,
    config: { variant: "filled", size },
    parts: ["leading", "trailing"].map(half => ({
      name: half, selector: `.mtrl-split-button__${half}`, centredHitHeight: true,
    })),
    properties: [],
  });
}

cases.push({ id: "filled/m/dark", scheme: "dark", mount, config: { variant: "filled", size: "m" }, parts });
cases.push({ id: "filled/m/disabled", state: "disabled", mount, config: { variant: "filled", size: "m", disabled: true }, parts });
cases.push({ id: "outlined/m/rest (border)", mount, config: { variant: "outlined", size: "m" }, parts });
cases.push({ id: "elevated/m/rest (shadow)", mount, config: { variant: "elevated", size: "m" }, parts });
cases.push({ id: "elevated/m/hover (shadow)", state: "hover", mount, config: { variant: "elevated", size: "m" }, parts });

// The press is the ripple wave, not the ::before state layer: read the wave.
cases.push({
  id: "filled/m/pressed (ripple wave)",
  state: "pressed",
  mount,
  config: { variant: "filled", size: "m" },
  parts: [
    // The press lands on the leading half, where the wave mounts.
    { name: "leading", selector: ".mtrl-split-button__leading" },
    { name: "ripple wave", selector: ".mtrl-ripple-wave" },
  ],
  properties: ["opacity", "backgroundColor", "width", "height"],
});

// The website specifies the closed chevron offset. Compose supplies the
// opacity of the checked trailing layer over the unchanged container tone.
for (const size of SIZES) {
  cases.push({
    id: `chevron offset/${size}`,
    mount,
    config: { variant: "filled", size },
    parts: [{ name: "chevron", selector: ".mtrl-split-button__chevron" }],
    properties: ["insetInlineStart"],
  });
  cases.push({
    id: `selected layer/${size}`,
    mount: (mtrl, host, config) => {
      const create = mtrl.createSplitButton as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
      const { variant, size: sizeName } = (config ?? {}) as MountOptions;
      const button = create({ text: "Split", variant, size: sizeName, items: [{ text: "One" }] });
      host.append(button.element);
      // Selected: the trailing half's menu is open.
      button.element.querySelector<HTMLElement>(".mtrl-split-button__trailing")?.click();
    },
    config: { variant: "filled", size },
    parts: [{ name: "trailing layer", selector: ".mtrl-split-button__trailing" }],
    properties: ["--mtrl-split-button-selected-opacity", "backgroundColor", "backgroundImage"],
  });
}

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "split-button", engine });
try {
  const rows = await harness.measure(chosen);
  console.log(JSON.stringify({ component: "split-button", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
