#!/usr/bin/env bun
// scripts/conformance/fab-menu.ts
/**
 * The "ours" column of the FAB-menu conformance table: the harness runs these
 * cases on origin/main and prints the JSON the table is written from. The
 * fixture asserts itself: every part a row names must be found with a box.
 *
 *   bun run scripts/conformance/fab-menu.ts            # every case
 *   bun run scripts/conformance/fab-menu.ts open       # rows whose id matches
 *
 * Compose is the other column: `COMPOSE_TOKENS_DIR=.compose-tokens-41.1.19
 * bun run scripts/conformance/compose-tokens.ts --only=FabMenuBaselineTokens,…`.
 */
import { assertFixture, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";
import type { StateProbe } from "./state-driver";

const COLORS = ["primary", "secondary", "tertiary"] as const;
const SIZES = ["default", "medium", "large"] as const;

const ICON = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`;

/** The FAB itself, its close face, the list, and the first two items. */
const parts = [
  { name: "fab", selector: ".mtrl-fab-menu__fab" },
  { name: "close icon", selector: ".mtrl-fab-menu__close" },
  { name: "list", selector: ".mtrl-fab-menu__list" },
  { name: "item 1", selector: ".mtrl-fab-menu__item:nth-child(1)" },
  { name: "item 2", selector: ".mtrl-fab-menu__item:nth-child(2)" },
  { name: "item content", selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-fab-menu__item-content" },
  { name: "item icon", selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-fab-menu__item-icon" },
  { name: "item text", selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-fab-menu__item-text" },
];

const properties = [
  "height", "width", "minWidth", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom",
  "gap", "columnGap", "rowGap",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "backgroundColor", "color", "boxShadow", "borderTopWidth", "borderTopColor",
  "fontSize", "lineHeight", "fontWeight", "letterSpacing",
  "opacity", "content", "display", "visibility",
];

type MountOptions = { icon: string; color?: string; size?: string };

/** Mount the open menu with the icon supplied as serializable case data. */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const options = config as MountOptions;
  const create = mtrl.createFabMenu as unknown as (settings: Record<string, unknown>) => {
    element: HTMLElement;
    open?: (event?: Event) => unknown;
  };
  // The m3.material.io FAB menu is the expressive list: pills above the FAB
  // that collapse into a close button. The baseline menu is the other
  // presentation and is not the page's subject.
  const settings: Record<string, unknown> = {
    icon: options.icon,
    ariaLabel: "Create",
    presentation: "list",
    items: [
      { text: "Item one", icon: options.icon, value: "one" },
      { text: "Item two", icon: options.icon, value: "two" },
      { text: "Item three", icon: options.icon, value: "three" },
    ],
  };
  for (const key of ["color", "size"] as const) {
    if (options[key] !== undefined) settings[key] = options[key];
  }
  const menu = create(settings);
  host.append(menu.element);
  menu.open?.();
};

const cases: Case[] = [];

// The three colour sets, open, light and dark.
for (const color of COLORS) {
  cases.push({ id: `${color}/open`, mount, config: { color }, parts, properties });
  cases.push({ id: `${color}/open dark`, scheme: "dark", mount, config: { color }, parts, properties });
}

// The FAB sizes the menu opens from: the close face is always 56 dp. Its own
// shadow is read at rest so the elevation tokens have a row to bind to.
const fabElevationProbe: StateProbe = {
  target: { selector: ".mtrl-fab-menu__fab" },
  elevation: "fab",
};
for (const size of SIZES) {
  cases.push({
    id: `primary/size ${size}/open`,
    mount,
    config: { color: "primary", size },
    parts,
    properties,
    stateProbe: fabElevationProbe,
  });
}

// The close button and the items at rest for every colour the active spine
// carries: each colour names its own close-button token set.
for (const color of COLORS) {
  cases.push({
    id: `${color}/close rest`,
    mount,
    config: { color },
    parts: [
      { name: "fab", selector: ".mtrl-fab-menu__fab" },
      { name: "close icon", selector: ".mtrl-fab-menu__close" },
    ],
    properties,
  });
  cases.push({
    id: `${color}/item rest`,
    mount,
    config: { color },
    parts: [
      { name: "item 1", selector: ".mtrl-fab-menu__item:nth-child(1)" },
      { name: "item content", selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-fab-menu__item-content" },
      { name: "item icon", selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-fab-menu__item-icon" },
      { name: "item text", selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-fab-menu__item-text" },
    ],
    properties,
  });
}

// States on the close face and on an item. The state lands on the first
// part, so the item's own row puts the item first. The driver presses the
// real control: the FAB's own ::before is its state layer, and an item's
// ::before is its item layer; each part's shadow carries the elevation.
const closeProbe: StateProbe = {
  target: { selector: ".mtrl-fab-menu__fab" },
  layer: { part: "fab layer" },
  elevation: "fab",
};
cases.push({
  id: "primary/close hover",
  state: "hover",
  mount,
  config: { color: "primary" },
  parts: [...parts, { name: "fab layer", selector: ".mtrl-fab-menu__fab", pseudo: "::before" as const }],
  properties,
  stateProbe: closeProbe,
});
const itemProbe: StateProbe = {
  target: { selector: ".mtrl-fab-menu__item:nth-child(1)" },
  layer: { part: "item layer" },
  elevation: "item 1",
};
const itemParts = [
  { name: "item 1", selector: ".mtrl-fab-menu__item:nth-child(1)" },
  { name: "item layer", selector: ".mtrl-fab-menu__item:nth-child(1)", pseudo: "::before" as const },
  { name: "list", selector: ".mtrl-fab-menu__list" },
];
cases.push({
  id: "primary/item hover",
  state: "hover",
  mount,
  config: { color: "primary" },
  before: 450,
  parts: itemParts,
  properties: ["height", "width", "boxShadow", "backgroundColor", "borderTopLeftRadius", "opacity", "content"],
  stateProbe: itemProbe,
});
cases.push({
  id: "primary/item focus",
  state: "focus-visible",
  mount,
  config: { color: "primary" },
  before: 450,
  parts: itemParts,
  properties: ["height", "width", "boxShadow", "backgroundColor", "borderTopLeftRadius", "opacity", "content"],
  stateProbe: itemProbe,
});
cases.push({
  id: "primary/item pressed",
  state: "pressed",
  mount,
  config: { color: "primary" },
  before: 450,
  parts: itemParts,
  properties: ["height", "width", "boxShadow", "backgroundColor", "borderTopLeftRadius"],
  stateProbe: {
    ...itemProbe,
    marker: { selector: ".mtrl-fab-menu__item:nth-child(1) .mtrl-ripple-wave" },
  },
});

// The anchor: the m3 page says the menu opens from the FAB's top trailing
// edge. The viewport at its left edge cannot fit a 155 px list to the left of
// the FAB, so the component aligns to the start there; the row is measured
// with the FAB against the page's end, where the end alignment can hold.
cases.push({
  id: "primary/anchor at the end edge",
  mount: (mtrl, host, config) => {
    const { icon } = config as MountOptions;
    const wrapper = document.createElement("div");
    wrapper.style.cssText = "width:300px;display:flex;justify-content:flex-end";
    host.append(wrapper);
    const create = mtrl.createFabMenu as unknown as (settings: Record<string, unknown>) => { element: HTMLElement; open?: () => unknown };
    const menu = create({
      icon,
      ariaLabel: "Create",
      presentation: "list",
      color: "primary",
      items: [
        { text: "Item one", icon, value: "one" },
        { text: "Item two", icon, value: "two" },
      ],
    });
    wrapper.append(menu.element);
    menu.open?.();
  },
  parts: [
    { name: "fab", selector: ".mtrl-fab-menu__fab" },
    { name: "list", selector: ".mtrl-fab-menu__list" },
  ],
  properties: ["width", "height"],
});

const chosen = selectFixtureCases(cases).map(testCase => ({
  ...testCase,
  config: { ...(testCase.config as MountOptions | undefined), icon: ICON },
}));
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "fab-menu", engine, viewport: { width: 900, height: 760 } });
try {
  // Opening runs the list's reveal, which measures the items as it animates:
  // the harness's own settle time covers it, and the list is read after it.
  const rows = await harness.measure(chosen);
  assertFixture(rows);
  console.log(JSON.stringify({ component: "fab-menu", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
