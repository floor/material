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
};

const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 10h16v4H4z"/></svg>';

/**
 * One mount for every case, taking its options as the case's data: the
 * factory's visible text is its content, and a closure cannot cross into the
 * page.
 */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { variant, size, disabled, icon, expanded } = (config ?? {}) as MountOptions;
  const create = mtrl.createSplitButton as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  // The new icon cases can open a menu on press release. Keep it inside the mount.
  const button = create({
    text: "Split", variant, size, disabled, icon,
    layer: icon ? "top" : undefined,
    items: [{ text: "One" }, { text: "Two" }],
  });
  host.append(button.element);
  if (expanded) button.element.querySelector<HTMLElement>(".mtrl-split-button__trailing")?.click();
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
      parts: [...iconParts, { name: "verifiedState", selector: `${leading}:disabled + ${trailing}:disabled` }],
    });
  }
}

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

// Borrowed Button paint belongs to the leading half. Opening the trailing
// menu does not select the leading action or change the Button token scope.
for (const variant of VARIANTS) {
  cases.push({
    id: `borrowed-button/${variant}/pressed opacity`,
    state: "pressed",
    mount,
    config: { variant, size: "m" },
    focusTarget: leading,
    stateProbe: { target: { selector: leading } },
    parts: [
      { name: "leading", selector: leading },
      { name: "verifiedState", selector: `${leading}:active` },
      { name: "ripple wave", selector: `${leading} .mtrl-ripple-wave` },
    ],
    properties: ["backgroundColor", "opacity"],
  });
}

for (const variant of ["filled", "tonal", "elevated"] as const) {
  cases.push({
    id: `borrowed-button/${variant}/rest shadow`,
    mount,
    config: { variant, size: "m" },
    parts: [{ name: "leading", selector: leading }],
    properties: ["boxShadow"],
  });
}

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
    properties: ["--mtrl-split-button-selected-opacity", "backgroundColor", "backgroundImage", "borderTopLeftRadius"],
  });
}

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "split-button", engine });
try {
  const rows = await harness.measure(chosen);
  for (const row of rows) {
    // The pill corners are half the button height: report them as percentages
    // so the round shape is not read as an arbitrary pixel radius.
    const lead = row.parts.leading ?? row.parts["trailing layer"];
    if (lead?.rect.height) {
      for (const part of [row.parts.leading, row.parts["trailing layer"]]) {
        if (!part) continue;
        const radius = part.style.borderTopLeftRadius ?? part.style.borderTopRightRadius;
        if (radius?.endsWith("px")) {
          part.style.radiusPercent = `${Math.round(10000 * Number.parseFloat(radius) / lead.rect.height) / 100}%`;
        }
      }
    }
  }
  console.log(JSON.stringify({ component: "split-button", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
