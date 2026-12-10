#!/usr/bin/env bun
// scripts/conformance/button-group.ts
/**
 * The "ours" column of the button-group conformance table: the harness runs
 * these cases on origin/main and prints the JSON the table is written from.
 *
 *   bun run scripts/conformance/button-group.ts            # every case
 *   bun run scripts/conformance/button-group.ts connected  # rows whose id matches
 *
 * M3's column: m3.material.io's button-groups specs page (standard padding by
 * size, the 2 dp connected gap, the inner corner per size) and Compose's
 * ConnectedButtonGroupSmallTokens in the pinned token files (see
 * compose-tokens.ts).
 */
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";

const SIZES = ["xs", "s", "m", "l", "xl"] as const;

/**
 * The parts of a three-button group: the container, the three buttons, and
 * the middle button's four corners (the inner ones differ from the outer).
 */
const parts = [
  { name: "group", selector: ".mtrl-button-group" },
  { name: "first", selector: ".mtrl-button:nth-child(1)" },
  { name: "middle", selector: ".mtrl-button:nth-child(2)" },
  { name: "last", selector: ".mtrl-button:nth-child(3)" },
];

const properties = [
  "height", "width", "minWidth", "gap", "columnGap", "rowGap",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "borderTopWidth", "borderTopColor", "backgroundColor", "paddingLeft", "paddingRight",
];

type MountOptions = {
  kind?: string;
  size?: string;
  variant?: string;
  shape?: string;
  density?: string;
  orientation?: string;
  selection?: string;
  count?: number;
  selectFirst?: boolean;
  mixed?: boolean;
  withLabelIcon?: boolean;
};

/** One mount for every case, taking its options as the case's data. */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { kind, size, variant, shape, density, orientation, selection, count, selectFirst, mixed, withLabelIcon } = (config ?? {}) as MountOptions;
  const create = mtrl.createButtonGroup as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  const buttons = Array.from({ length: count ?? 3 }, (_, index) => ({
    text: `B${index + 1}`, value: `b${index + 1}`,
    ...(withLabelIcon ? { icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>' } : {}),
    ...(mixed && index === 0 ? { variant: "filled", size: "l", width: "wide" } : {}),
  }));
  const group = create({ kind, size, variant, shape, density, orientation, selection, buttons });
  host.append(group.element);
  // A selected button is the group's first: a click toggles it.
  if (selectFirst) group.element.querySelector<HTMLElement>(".mtrl-button")?.click();
};

const cases: Case[] = [{
  id: "standard/mixed-options", mount, config: { kind: "standard", variant: "tonal", size: "s", mixed: true },
  properties, parts: [
    ...parts, { name: "filledItem", selector: ".mtrl-button-group > .mtrl-button--filled:first-child" },
    { name: "largeItem", selector: ".mtrl-button-group > .mtrl-button--large:first-child" },
    { name: "wideItem", selector: ".mtrl-button-group > .mtrl-button--wide:first-child" },
  ],
}];

// Standard groups: the padding between buttons per size (18/12/8/8/8 dp).
for (const size of SIZES) {
  cases.push(
    { id: `standard/${size}/rest`, mount, config: { kind: "standard", size }, parts, properties },
    { id: `standard/square/${size}/rest`, mount, config: { kind: "standard", shape: "square", size }, parts, properties },
    { id: `standard/${size}/outlined`, mount, config: { kind: "standard", size, variant: "outlined" }, parts, properties },
    { id: `standard/${size}/label icon`, mount, config: { kind: "standard", size, withLabelIcon: true }, properties,
      parts: [...parts, { name: "middleIcon", selector: ".mtrl-button:nth-child(2) .mtrl-button__icon" }] },
  );
}

// Connected groups, round and square: the 2 dp gap and the inner corners
// (4/8/8/16/20 dp), with the outer corner on the same shape scale.
for (const shape of ["round", "square"] as const) {
  for (const size of SIZES) {
    cases.push({ id: `connected/${shape}/${size}/rest`, mount, config: { kind: "connected", size, shape }, parts, properties });
  }
}

// A connected group of one round size s button: the group's container shape,
// a full corner on all four sides of its only item.
cases.push({ id: "connected/round/s/single", mount, config: { kind: "connected", size: "s", shape: "round", count: 1 }, parts, properties });

// A connected group selects: the selected button becomes a pill (50 % corner).
for (const shape of ["round", "square"] as const) {
  for (const size of SIZES) {
    cases.push({ id: `connected/${shape}/${size}/selected`, mount,
      config: { kind: "connected", size, shape, selection: "single", selectFirst: true }, parts, properties });
    cases.push({ id: `standard/${shape}/${size}/selected`, mount,
      config: { kind: "standard", size, shape, selection: "single", selectFirst: true }, parts, properties });
  }
}

// Density: four levels on a small group, whose buttons start at 40 dp.
for (const kind of ["standard", "connected"] as const) {
  for (const density of [0, -1, -2, -3]) {
    cases.push({
      id: `${kind}/s/density ${density}`, density, mount, config: { kind, size: "s" },
      parts: parts.map(part => part.name === "middle" ? { ...part, centredHitHeight: true } : part),
      properties,
    });
  }
}

// The group's own density option, which sets the same variable on itself.
for (const density of ["comfortable", "compact"] as const) {
  cases.push({ id: `standard/s/density option ${density}`, mount, config: { kind: "standard", size: "s", density }, parts, properties });
}

// The group follows its buttons: a denser button takes its group's height
// with it (m3.material.io: "Button groups adapt to the height of the buttons
// inside, including when density is applied").
for (const kind of ["standard", "connected"] as const) {
  for (const density of [0, -2, -3]) {
    cases.push({ id: `${kind}/s/follows buttons at ${density}`, density, mount, config: { kind, size: "s" }, parts,
      properties: ["height", "gap", "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"] });
  }
}

// Vertical orientation: the same spacing down the column.
cases.push({ id: "standard/m/vertical", mount, config: { kind: "standard", size: "m", orientation: "vertical" }, parts, properties });
cases.push({ id: "connected/m/vertical", mount, config: { kind: "connected", size: "m", orientation: "vertical" }, parts, properties });

// Pressed inner corner by size (m3.material.io/components/button-groups/specs,
// read 2026-11-29): 4dp at xs, s and m, 12dp at l, 16dp at xl. A standard
// group's pressed button widens while its neighbours narrow.
for (const size of SIZES) {
  cases.push({ id: `connected/${size}/pressed (middle)`, state: "pressed", mount, config: { kind: "connected", size }, parts, properties });
  cases.push({ id: `standard/${size}/pressed (middle)`, state: "pressed", mount, config: { kind: "standard", size }, parts, properties });
}

// A standard group's toggle swaps its resting shape on selection (round to
// square, as a standalone toggle button does).
cases.push({ id: "standard/m/selected (toggle)", mount, config: { kind: "standard", size: "m", selection: "single", selectFirst: true }, parts, properties });

// Minimum width: xs and s connected groups have 48 dp targets.
for (const size of ["xs", "s"] as const) {
  cases.push({ id: `connected/m/min width ${size}`, mount, config: { kind: "connected", size, count: 1 }, parts, properties });
}

// The icon-button group the specs page shows (a row of icon buttons).
cases.push({
  id: "standard/m/icon buttons",
  mount: (mtrl, host) => {
    const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`;
    const create = mtrl.createButtonGroup as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
    const group = create({ kind: "standard", size: "m", buttons: [{ icon, ariaLabel: "One" }, { icon, ariaLabel: "Two" }, { icon, ariaLabel: "Three" }] });
    host.append(group.element);
  },
  parts: [
    { name: "group", selector: ".mtrl-button-group" },
    { name: "first", selector: ".mtrl-icon-button:nth-child(1)" },
    { name: "middle", selector: ".mtrl-icon-button:nth-child(2)" },
    { name: "last", selector: ".mtrl-icon-button:nth-child(3)" },
  ],
  properties,
});

const chosen = selectFixtureCases(cases);
const chosenIds = new Set(chosen.map(({ id }) => id));
const restByPress = new Map(SIZES.map(size => [`standard/${size}/pressed (middle)`, `standard/${size}/rest`]));
const comparisonIds = new Set(chosen.flatMap(({ id }) => {
  const rest = restByPress.get(id);
  return rest ? [rest] : [];
}));
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "button-group", engine });
try {
  const measurements = await harness.measure(cases.filter(({ id }) => chosenIds.has(id) || comparisonIds.has(id)));
  const byId = new Map(measurements.map(row => [row.id, row]));
  const rows = measurements.filter(({ id }) => chosenIds.has(id));
  for (const { id, parts } of rows) {
    const rest = restByPress.get(id);
    if (rest) {
      const baseline = byId.get(rest)?.parts.middle?.rect.width;
      const middle = parts.middle;
      if (!baseline || !middle) throw new Error(`${id}: missing resting or pressed button box`);
      // CSS layout quantizes the two box widths separately. Report change
      // to one decimal place so subpixel layout precision isn't a drift.
      middle.style.pressedWidthChange = `${Math.round(1000 * (middle.rect.width - baseline) / baseline) / 10}%`;
    }
    if (id.startsWith("connected/") && id.endsWith("/selected")) {
      const first = parts.first;
      const radius = first?.style.borderTopRightRadius;
      if (!first?.rect.height || !radius) throw new Error(`${id}: missing selected inner corner`);
      first.style.innerRadiusPercent = radius.endsWith("px")
        ? `${Math.round(10000 * Number.parseFloat(radius) / first.rect.height) / 100}%` : radius;
    }
  }
  console.log(JSON.stringify({ component: "button-group", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
