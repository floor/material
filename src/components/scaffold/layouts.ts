// src/components/scaffold/layouts.ts
//
// Scaffold layouts as data (#2101, step 1).
//
// Each preset (list-detail, supporting-pane, split-pane, feed, single-pane) is
// a `LayoutDefinition` value. The scaffold script reads the definition's
// properties rather than comparing layout names.
//
// M3 layout references (read 2026-12-22):
// - https://m3.material.io/foundations/layout/scaffold/panes
//   ("All layouts need at least one flexible pane", "Don't use more than three
//   panes", fixed widths 360dp / 412dp, adaptation strategies show-and-hide / reflow)
// - https://m3.material.io/foundations/layout/breakpoints/overview
//   (compact <600dp, medium 600-839dp, expanded 840-1199dp, large 1200-1599dp,
//   extra-large 1600dp+; single pane at compact/medium, two at expanded/large,
//   three at extra-large)

import type { ScaffoldLayout, ScaffoldPane, ScaffoldSize } from "./types";

/** Width rule of a pane: flexible, M3's default fixed width (360/412 px), or whole CSS pixels (1..10000). */
export type LayoutPaneWidth = "flex" | "fixed" | number;

/** How a pane adapts when fewer panes fit side by side (`"hide"` by default; `"reflow"` stacks below). */
export type LayoutPaneAdapt = "hide" | "reflow";

/** One pane in a layout definition, in document and visual order. */
export interface LayoutPaneDefinition<Name extends string = string> {
  readonly name: Name;
  readonly width: LayoutPaneWidth;
  /** Relative importance when fewer panes fit than are defined (higher stays visible). */
  readonly priority?: number;
  /** Adaptation when the pane cannot fit beside others (`"hide"` by default; scaffold-wide `reflow` stays as shorthand). */
  readonly adapt?: LayoutPaneAdapt;
  /** Optional default accessible label for the pane. */
  readonly label?: string;
}

/** A size class or whole CSS pixel width (1..10000) at which an additional pane shows. */
export type LayoutBreakpoint = ScaffoldSize | number;

/** Minimum frame widths where two or three panes show side by side. */
export interface LayoutShows {
  readonly two?: LayoutBreakpoint;
  readonly three?: LayoutBreakpoint;
}

/** Input accepted by `defineLayout`. */
export interface LayoutInput<Name extends string = string> {
  readonly panes: readonly LayoutPaneDefinition<Name>[];
  /** Where `dismiss()` returns. Defaults to the first pane. */
  readonly home?: Name;
  /** Where two or three panes show side by side. */
  readonly shows?: LayoutShows;
  /** Centre the spacer between two flexible panes (`split-pane`). @default false */
  readonly split?: boolean;
}

/** A validated scaffold layout definition. */
export interface LayoutDefinition<Name extends string = string> {
  /** Built-in preset name, when this definition is one of the five stock presets. */
  readonly name?: ScaffoldLayout;
  readonly panes: readonly LayoutPaneDefinition<Name>[];
  readonly home: Name;
  readonly shows: LayoutShows;
  /** Centred spacer between two flexible panes. */
  readonly split: boolean;
  /** Whether the fixed pane can flip between leading and trailing (`supporting-pane`). */
  readonly flippable: boolean;
  /** Whether a single pane has no default accessible name unless explicitly labelled (`single-pane`). */
  readonly unnamedDefault: boolean;
  /** Pane resized by the drag handle (`null` for single-pane layouts). */
  readonly controlledPane: Name | null;
}

const SIZE_BREAKPOINTS: Readonly<Record<ScaffoldSize, number>> = {
  compact: 0,
  medium: 600,
  expanded: 840,
  large: 1200,
  "extra-large": 1600,
};

const PANE_NAME_RE = /^[a-z][a-z0-9-]*$/;

const isWholePx = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10_000;

const isValidBreakpoint = (value: unknown): value is LayoutBreakpoint =>
  (typeof value === "string" && Object.hasOwn(SIZE_BREAKPOINTS, value)) || isWholePx(value);

/** Convert a `LayoutBreakpoint` to whole CSS pixels, falling back when omitted. */
export const breakpointPx = (bp: LayoutBreakpoint | undefined, fallback: number): number => {
  if (bp === undefined) return fallback;
  return typeof bp === "number" ? bp : SIZE_BREAKPOINTS[bp];
};

const controlledOf = <Name extends string>(panes: readonly LayoutPaneDefinition<Name>[]): Name | null => {
  if (panes.length < 2) return null;
  const fixed = panes.find((pane) => pane.width !== "flex");
  return fixed ? fixed.name : panes[0]!.name;
};

interface PresetFlags {
  readonly name: ScaffoldLayout;
  readonly flippable?: boolean;
  readonly unnamedDefault?: boolean;
}

const buildLayout = <const Name extends string>(
  input: LayoutInput<Name>,
  preset?: PresetFlags,
): LayoutDefinition<Name> => {
  const { panes } = input;
  if (!Array.isArray(panes) || panes.length < 1 || panes.length > 3) {
    throw new RangeError("Scaffold layout must define 1 to 3 panes");
  }

  const seen = new Set<string>();
  let hasFlex = false;
  const normalizedPanes: LayoutPaneDefinition<Name>[] = panes.map((pane) => {
    if (!PANE_NAME_RE.test(pane.name)) {
      throw new TypeError(`Invalid scaffold pane name "${pane.name}": must be a lower-case word`);
    }
    if (seen.has(pane.name)) {
      throw new TypeError(`Duplicate scaffold pane name "${pane.name}"`);
    }
    seen.add(pane.name);

    if (pane.width === "flex") {
      hasFlex = true;
    } else if (pane.width !== "fixed" && !isWholePx(pane.width)) {
      throw new RangeError(`Invalid width for pane "${pane.name}": expected "flex", "fixed", or whole pixels 1..10000`);
    }

    const adapt: LayoutPaneAdapt = pane.adapt ?? "hide";
    if (adapt !== "hide" && adapt !== "reflow") {
      throw new TypeError(`Invalid adapt mode "${String(adapt)}" for pane "${pane.name}": expected "hide" or "reflow"`);
    }

    return Object.freeze({
      name: pane.name,
      width: pane.width,
      ...(pane.priority !== undefined ? { priority: pane.priority } : {}),
      adapt,
      ...(pane.label !== undefined ? { label: pane.label } : {}),
    });
  });

  if (!hasFlex) {
    throw new TypeError("Scaffold layout must include at least one flexible pane");
  }

  const home = (input.home ?? normalizedPanes[0]!.name) as Name;
  if (!seen.has(home)) {
    throw new TypeError(`Scaffold layout home "${home}" is not one of its panes`);
  }

  const showsIn = input.shows ?? {};
  if (showsIn.two !== undefined && !isValidBreakpoint(showsIn.two)) {
    throw new RangeError("Scaffold layout shows.two must be a size class or whole pixels 1..10000");
  }
  if (showsIn.three !== undefined && !isValidBreakpoint(showsIn.three)) {
    throw new RangeError("Scaffold layout shows.three must be a size class or whole pixels 1..10000");
  }

  const shows: LayoutShows = Object.freeze({
    ...(showsIn.two !== undefined ? { two: showsIn.two } : {}),
    ...(showsIn.three !== undefined
      ? { three: showsIn.three }
      : normalizedPanes.length === 3
        ? { three: "extra-large" as const }
        : {}),
  });

  return Object.freeze({
    ...(preset ? { name: preset.name } : {}),
    panes: Object.freeze(normalizedPanes),
    home,
    shows,
    split: Boolean(input.split),
    flippable: Boolean(preset?.flippable),
    unnamedDefault: Boolean(preset?.unnamedDefault),
    controlledPane: controlledOf(normalizedPanes),
  });
};

/**
 * Define a typed, validated scaffold layout as data.
 *
 * Enforces M3's limits at creation time: 1 to 3 panes, lower-case pane names,
 * at least one flexible pane, and bounded whole-pixel widths (1..10000).
 */
export const defineLayout = <const Name extends string>(
  input: LayoutInput<Name>,
): LayoutDefinition<Name> => buildLayout(input);

/** M3 list-detail canonical layout: fixed list pane + flexible detail pane from expanded (840 px). */
export const listDetail: LayoutDefinition<"list" | "detail"> = buildLayout(
  {
    panes: [
      { name: "list", width: "fixed" },
      { name: "detail", width: "flex" },
    ],
    home: "list",
    shows: { two: "expanded" },
  },
  { name: "list-detail" },
);

/** M3 supporting-pane canonical layout: flexible main pane + fixed supporting pane (flippable) from expanded (840 px). */
export const supportingPane: LayoutDefinition<"main" | "supporting"> = buildLayout(
  {
    panes: [
      { name: "main", width: "flex" },
      { name: "supporting", width: "fixed" },
    ],
    home: "main",
    shows: { two: "expanded" },
  },
  { name: "supporting-pane", flippable: true },
);

/** Split-pane layout: two flexible panes with a centred spacer from medium (600 px). */
export const splitPane: LayoutDefinition<"primary" | "secondary"> = buildLayout(
  {
    panes: [
      { name: "primary", width: "flex" },
      { name: "secondary", width: "flex" },
    ],
    home: "primary",
    shows: { two: "medium" },
    split: true,
  },
  { name: "split-pane" },
);

/** M3 feed canonical layout: one flexible feed pane. */
export const feed: LayoutDefinition<"feed"> = buildLayout(
  {
    panes: [{ name: "feed", width: "flex" }],
    home: "feed",
  },
  { name: "feed" },
);

/** Single-pane layout: one flexible main pane with no default accessible label. */
export const singlePane: LayoutDefinition<"main"> = buildLayout(
  {
    panes: [{ name: "main", width: "flex" }],
    home: "main",
  },
  { name: "single-pane", unnamedDefault: true },
);

/** Lookup table of the five stock presets by their string name. */
export const PRESET_LAYOUTS: Readonly<Record<ScaffoldLayout, LayoutDefinition<ScaffoldPane>>> = Object.freeze({
  "list-detail": listDetail as LayoutDefinition<ScaffoldPane>,
  "supporting-pane": supportingPane as LayoutDefinition<ScaffoldPane>,
  "split-pane": splitPane as LayoutDefinition<ScaffoldPane>,
  feed: feed as LayoutDefinition<ScaffoldPane>,
  "single-pane": singlePane as LayoutDefinition<ScaffoldPane>,
});

/** True when `value` is one of the five stock preset layout names. */
export const isPresetLayout = (value: unknown): value is ScaffoldLayout =>
  typeof value === "string" && Object.hasOwn(PRESET_LAYOUTS, value);

/** Resolve a preset name (or definition) to its `LayoutDefinition`, defaulting to `listDetail`. */
export const resolveLayout = (
  layout: ScaffoldLayout | LayoutDefinition<ScaffoldPane> | string | null | undefined,
): LayoutDefinition<ScaffoldPane> => {
  if (typeof layout === "object" && layout !== null && Array.isArray(layout.panes)) {
    return layout;
  }
  return isPresetLayout(layout) ? PRESET_LAYOUTS[layout] : PRESET_LAYOUTS["list-detail"];
};

/** Width rule of a named pane within a layout definition. */
export const paneWidthOf = (def: LayoutDefinition, pane: string): LayoutPaneWidth | undefined =>
  def.panes.find((entry) => entry.name === pane)?.width;
