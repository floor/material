// src/components/scaffold/layouts.ts
//
// Scaffold layouts as data (layout design, §13a).
//
// Each preset (list-detail, supporting-pane, split-pane, feed, single-pane) is
// a `LayoutDefinition` value. The scaffold script reads the definition's
// properties and derived helpers rather than comparing layout names.
//
// M3 layout references (read 2026-12-22):
// - https://m3.material.io/foundations/layout/scaffold/panes
//   ("All layouts need at least one flexible pane", "Don't use more than three
//   panes", "A split-pane layout keeps the spacer visually centered",
//   fixed widths 360dp / 412dp, adaptation strategies show-and-hide / reflow)
// - https://m3.material.io/foundations/layout/breakpoints/overview
//   (compact <600dp, medium 600-839dp, expanded 840-1199dp, large 1200-1599dp,
//   extra-large 1600dp+; single pane at compact/medium, two at expanded/large,
//   three at extra-large)

import { BREAKPOINT_NAMES, DEFAULT_BREAKPOINT_PROFILE, type BreakpointProfile } from "../../core/layout/breakpoints";
import type { ScaffoldLayout, ScaffoldPane, ScaffoldSize } from "./types";

/** Width rule of a pane: flexible, M3's default fixed width (360/412 px), or whole CSS pixels (1..10000). */
export type LayoutPaneWidth = "flex" | "fixed" | number;

/** How a pane adapts when fewer panes fit side by side (`"hide"` or `"reflow"`). */
export type LayoutPaneAdapt = "hide" | "reflow";

/** One pane in a layout definition, in document and visual order. */
export interface LayoutPaneDefinition<Name extends string = string> {
  readonly name: Name;
  readonly width: LayoutPaneWidth;
  /** Relative importance when fewer panes fit than are defined (whole number; higher stays visible). */
  readonly priority?: number;
  /** Adaptation when the pane cannot fit beside others; when absent, stays absent. */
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

/** Input accepted by `defineLayout`. Pane names are inferred from `panes` alone. */
export interface LayoutInput<Name extends string = string> {
  readonly panes: readonly LayoutPaneDefinition<Name>[];
  /** Where `dismiss()` returns. Defaults to the first pane. */
  readonly home?: NoInfer<Name>;
  /** Where two or three panes show side by side. */
  readonly shows?: LayoutShows;
}

/** A validated, frozen scaffold layout definition. */
export interface LayoutDefinition<Name extends string = string> {
  readonly panes: readonly LayoutPaneDefinition<Name>[];
  readonly home: Name;
  readonly shows: LayoutShows;
}

/** Nominal brand: spreading a preset object drops its private member. */
declare class PresetLayoutBrand {
  private readonly presetBrand: undefined;
}

/** A stock definition whose preset identity is preserved by `defineLayout`. */
export interface PresetLayoutDefinition<Name extends string = string> extends LayoutDefinition<Name>, PresetLayoutBrand {}

// Breakpoint widths are the generated numeric tuple from the Sass map
// (src/core/layout/breakpoint-defaults.generated.ts), never a second table.
const BREAKPOINT_NAME_SET: ReadonlySet<string> = new Set(BREAKPOINT_NAMES);

const TOP_KEYS = new Set(["panes", "home", "shows"]);
const PANE_KEYS = new Set(["name", "width", "priority", "adapt", "label"]);
const SHOWS_KEYS = new Set(["two", "three"]);
const RESERVED_PANE_NAMES = new Set([
  "top",
  "bottom",
  "leading",
  "trailing",
  "top-rail",
  "bottom-rail",
  "extra",
]);
const PANE_NAME_RE = /^[a-z][a-z0-9-]*$/;

/** Every definition created by `defineLayout` or a built-in preset. */
const DEFINED_LAYOUTS = new WeakSet<LayoutDefinition>();
/** Maps the five stock preset definitions to their preset names by identity. */
const PRESET_NAME_BY_DEF = new WeakMap<LayoutDefinition, ScaffoldLayout>();

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const assertKnownKeys = (record: Record<string, unknown>, allowed: ReadonlySet<string>, context: string): void => {
  for (const key of Reflect.ownKeys(record)) {
    if (typeof key !== "string" || !allowed.has(key)) {
      throw new TypeError(`Unknown key "${String(key)}" in ${context}`);
    }
  }
};

const isWholePx = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10_000;

const isValidBreakpoint = (value: unknown): value is LayoutBreakpoint =>
  (typeof value === "string" && BREAKPOINT_NAME_SET.has(value)) || isWholePx(value);

/** Convert a `LayoutBreakpoint` to whole CSS pixels, resolving named values through the profile. */
export const breakpointPx = (
  bp: LayoutBreakpoint | undefined,
  fallback: number,
  profile: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE,
): number => {
  if (bp === undefined) return fallback;
  return typeof bp === "number" ? bp : profile[bp];
};

interface BuildLayoutOptions {
  readonly presetName?: ScaffoldLayout;
}

function buildLayout<const Name extends string>(
  input: LayoutInput<Name>,
  options: { readonly presetName: ScaffoldLayout },
): PresetLayoutDefinition<Name>;
function buildLayout<const Name extends string>(input: LayoutInput<Name>): LayoutDefinition<Name>;
function buildLayout<const Name extends string>(
  input: LayoutInput<Name>,
  { presetName }: BuildLayoutOptions = {},
): LayoutDefinition<Name> | PresetLayoutDefinition<Name> {
  if (!isPlainRecord(input)) {
    throw new TypeError("Scaffold layout definition must be an object");
  }
  assertKnownKeys(input, TOP_KEYS, "scaffold layout");

  const { panes } = input;
  if (!Array.isArray(panes) || panes.length < 1 || panes.length > 3) {
    throw new RangeError("Scaffold layout must define between 1 and 3 panes");
  }

  const seen = new Set<string>();
  let hasFlex = false;
  let allFlex = true;

  const normalizedPanes = panes.map((raw, index): LayoutPaneDefinition<Name> => {
    if (!isPlainRecord(raw)) {
      throw new TypeError(`Scaffold layout pane at index ${index} must be an object`);
    }
    assertKnownKeys(raw, PANE_KEYS, `scaffold layout pane at index ${index}`);

    const name = raw.name;
    if (
      typeof name !== "string" ||
      !PANE_NAME_RE.test(name) ||
      RESERVED_PANE_NAMES.has(name) ||
      name.endsWith("-top") ||
      name.endsWith("-bottom")
    ) {
      throw new TypeError(`Invalid or reserved scaffold pane name: ${String(name)}`);
    }
    if (seen.has(name)) {
      throw new TypeError(`Duplicate scaffold pane name: ${name}`);
    }
    seen.add(name);

    const width = raw.width;
    if (width === "flex") {
      hasFlex = true;
    } else if (width === "fixed" || isWholePx(width)) {
      allFlex = false;
    } else {
      throw new RangeError(`Invalid width for scaffold pane "${name}"`);
    }

    const priority = raw.priority;
    const hasPriority = typeof priority === "number";
    if (priority !== undefined && (!hasPriority || !Number.isInteger(priority))) {
      throw new TypeError(`Priority for scaffold pane "${name}" must be a whole number`);
    }

    const adapt = raw.adapt;
    const hasAdapt = adapt === "hide" || adapt === "reflow";
    if (adapt !== undefined && !hasAdapt) {
      throw new TypeError(`Invalid adapt mode for scaffold pane "${name}": ${String(adapt)}`);
    }

    const label = raw.label;
    const hasLabel = typeof label === "string";
    if (label !== undefined && !hasLabel) {
      throw new TypeError(`Label for scaffold pane "${name}" must be a string`);
    }

    return Object.freeze({
      name: name as Name,
      width,
      ...(hasPriority ? { priority } : {}),
      ...(hasAdapt ? { adapt } : {}),
      ...(hasLabel ? { label } : {}),
    });
  });

  if (!hasFlex) {
    throw new TypeError("Scaffold layout must include at least one flexible pane");
  }

  const rawHome = input.home;
  if (rawHome !== undefined && typeof rawHome !== "string") {
    throw new TypeError("Scaffold layout home must be a string");
  }
  const home = (rawHome ?? normalizedPanes[0]!.name) as Name;
  if (!seen.has(home)) {
    throw new TypeError(`Scaffold layout home "${home}" is not one of its panes`);
  }

  let showsIn: Record<string, unknown> = {};
  if (input.shows !== undefined) {
    if (!isPlainRecord(input.shows)) {
      throw new TypeError("Scaffold layout shows must be an object");
    }
    assertKnownKeys(input.shows, SHOWS_KEYS, "scaffold layout shows");
    showsIn = input.shows;
  }

  const rawTwo = showsIn.two;
  const rawThree = showsIn.three;
  const hasTwo = isValidBreakpoint(rawTwo);
  const hasThree = isValidBreakpoint(rawThree);

  if (rawTwo !== undefined) {
    if (normalizedPanes.length < 2) {
      throw new RangeError("Single-pane scaffold layout cannot specify shows.two");
    }
    if (!hasTwo) {
      throw new RangeError("Scaffold layout shows.two must be a size class or whole pixels 1..10000");
    }
  }
  if (rawThree !== undefined) {
    if (normalizedPanes.length < 3) {
      throw new RangeError("Scaffold layout with fewer than three panes cannot specify shows.three");
    }
    if (!hasThree) {
      throw new RangeError("Scaffold layout shows.three must be a size class or whole pixels 1..10000");
    }
  }

  const two: LayoutBreakpoint | undefined =
    hasTwo
      ? rawTwo
      : normalizedPanes.length >= 2
        ? (allFlex ? "medium" : "expanded")
        : undefined;
  const three: LayoutBreakpoint | undefined =
    hasThree
      ? rawThree
      : normalizedPanes.length === 3
        ? "extra-large"
        : undefined;

  if (two !== undefined && three !== undefined && breakpointPx(two, 0) > breakpointPx(three, 0)) {
    throw new RangeError("Scaffold layout shows.two must not exceed shows.three");
  }

  // The shipped custom rules cover one fixed pane and one flexible pane.
  if (!presetName) {
    if (normalizedPanes.length === 1) {
      throw new RangeError("Custom scaffold layouts must define a fixed and a flexible pane");
    }
    if (normalizedPanes.length === 3) {
      throw new RangeError("Three-pane custom scaffold layouts are not yet supported");
    }
    if (normalizedPanes.length === 2 && allFlex) {
      throw new RangeError("Custom two-flexible-pane layouts are not yet supported; use splitPane");
    }
  }

  const shows: LayoutShows = Object.freeze({
    ...(two !== undefined ? { two } : {}),
    ...(three !== undefined ? { three } : {}),
  });

  const definition: LayoutDefinition<Name> = Object.freeze({
    panes: Object.freeze(normalizedPanes),
    home,
    shows,
  });

  DEFINED_LAYOUTS.add(definition);
  if (presetName) PRESET_NAME_BY_DEF.set(definition, presetName);
  return definition;
}

/**
 * Define a typed, validated scaffold layout as data.
 *
 * Custom layouts have one fixed pane and one flexible pane, in either order.
 * Pane names must be lowercase and must not collide with regions or pane bars.
 * `home` defaults to the first pane. A pane-level `adapt` overrides `reflow`.
 */
export function defineLayout<const Name extends string>(input: PresetLayoutDefinition<Name>): PresetLayoutDefinition<Name>;
export function defineLayout<const Name extends string>(input: LayoutInput<Name>): LayoutDefinition<Name>;
export function defineLayout<const Name extends string>(
  input: LayoutInput<Name>,
): LayoutDefinition<Name> {
  if (typeof input === "object" && input !== null && PRESET_NAME_BY_DEF.has(input as LayoutDefinition)) {
    return input as LayoutDefinition<Name>;
  }
  return buildLayout(input);
}

/** M3 list-detail canonical layout: fixed list pane + flexible detail pane from expanded (840 px). */
export const listDetail: PresetLayoutDefinition<"list" | "detail"> = buildLayout(
  {
    panes: [
      { name: "list", width: "fixed" },
      { name: "detail", width: "flex" },
    ],
    home: "list",
    shows: { two: "expanded" },
  },
  { presetName: "list-detail" },
);

/** M3 supporting-pane canonical layout: flexible main pane + fixed supporting pane (flippable) from expanded (840 px). */
export const supportingPane: PresetLayoutDefinition<"main" | "supporting"> = buildLayout(
  {
    panes: [
      { name: "main", width: "flex" },
      { name: "supporting", width: "fixed" },
    ],
    home: "main",
    shows: { two: "expanded" },
  },
  { presetName: "supporting-pane" },
);

/** Split-pane layout: two flexible panes with a centred spacer from medium (600 px). */
export const splitPane: PresetLayoutDefinition<"primary" | "secondary"> = buildLayout(
  {
    panes: [
      { name: "primary", width: "flex" },
      { name: "secondary", width: "flex" },
    ],
    home: "primary",
    shows: { two: "medium" },
  },
  { presetName: "split-pane" },
);

/** M3 feed canonical layout: one flexible feed pane. */
export const feed: PresetLayoutDefinition<"feed"> = buildLayout(
  {
    panes: [{ name: "feed", width: "flex" }],
    home: "feed",
  },
  { presetName: "feed" },
);

/** Single-pane layout: one flexible main pane with no default accessible label. */
export const singlePane: PresetLayoutDefinition<"main"> = buildLayout(
  {
    panes: [{ name: "main", width: "flex" }],
    home: "main",
  },
  { presetName: "single-pane" },
);

/** Lookup table of the five stock presets by their string name. */
export const PRESET_LAYOUTS: Readonly<Record<ScaffoldLayout, PresetLayoutDefinition<ScaffoldPane>>> = Object.freeze({
  "list-detail": listDetail,
  "supporting-pane": supportingPane,
  "split-pane": splitPane,
  feed,
  "single-pane": singlePane,
});

/** True when `value` is one of the five stock preset layout names (own-key check). */
export const isPresetLayout = (value: unknown): value is ScaffoldLayout =>
  typeof value === "string" && Object.hasOwn(PRESET_LAYOUTS, value);

/** True when `value` is a `LayoutDefinition` created by `defineLayout` or a built-in preset. */
export const isLayoutDefinition = (value: unknown): value is LayoutDefinition =>
  typeof value === "object" && value !== null && DEFINED_LAYOUTS.has(value as LayoutDefinition);

/** Built-in preset name for a definition, identified by object identity. */
export const presetNameOf = (def: LayoutDefinition): ScaffoldLayout | undefined =>
  PRESET_NAME_BY_DEF.get(def);

/** Derived split-pane role: two flexible panes share a centred spacer and ratio handle. */
export const isSplitLayout = (def: LayoutDefinition): boolean =>
  def.panes.length === 2 && def.panes.every((pane) => pane.width === "flex");

/** Derived preset flag: whether the fixed pane can flip between leading and trailing (`supportingPane`). */
export const isFlippableLayout = (def: LayoutDefinition): boolean => def === supportingPane;

/** Derived preset flag: whether the pane has no default accessible name (`singlePane`). */
export const isUnnamedDefaultLayout = (def: LayoutDefinition): boolean => def === singlePane;

/** Derived controlled pane resized by the drag handle (`null` for single-pane layouts). */
export const controlledPaneOfDef = <Name extends string>(def: LayoutDefinition<Name>): Name | null => {
  if (def.panes.length < 2) return null;
  const fixed = def.panes.find((pane) => pane.width !== "flex");
  return fixed ? fixed.name : def.panes[0]!.name;
};

/**
 * Resolve a preset name or a `defineLayout` output to its `LayoutDefinition`.
 * Accepts only `defineLayout` output for object inputs; refuses plain objects.
 */
export function resolveLayout<Name extends string>(layout: LayoutDefinition<Name>): LayoutDefinition<Name>;
export function resolveLayout(layout: string | null | undefined): LayoutDefinition<ScaffoldPane>;
export function resolveLayout(layout: string | LayoutDefinition | null | undefined): LayoutDefinition;
export function resolveLayout(layout: string | LayoutDefinition | null | undefined): LayoutDefinition {
  if (typeof layout === "object" && layout !== null) {
    if (!DEFINED_LAYOUTS.has(layout)) {
      throw new TypeError("Scaffold layout definition must be created with defineLayout()");
    }
    return layout;
  }
  return isPresetLayout(layout) ? PRESET_LAYOUTS[layout] : PRESET_LAYOUTS["list-detail"];
}

/** Recover the definition once from an element or server attribute. */
export const parseLayoutAttribute = (value: string | null | undefined): LayoutDefinition =>
  value?.trimStart().startsWith("{") ? defineLayout(JSON.parse(value) as LayoutInput) : resolveLayout(value);

/**
 * Serialize a scaffold layout to its single wire form:
 * - A built-in preset returns its preset name (so `supportingPane` keeps its flip).
 * - A custom `defineLayout` definition returns normalised JSON in a fixed key order.
 * - Strings pass through; `null` and `undefined` return `undefined`.
 */
export const serializeLayout = (
  layout: ScaffoldLayout | LayoutDefinition | string | null | undefined,
): string | undefined => {
  if (layout === null || layout === undefined) return undefined;
  if (typeof layout === "string") return layout;
  if (!isLayoutDefinition(layout)) {
    throw new TypeError("Scaffold layout definition must be created with defineLayout()");
  }
  const preset = PRESET_NAME_BY_DEF.get(layout);
  if (preset) return preset;

  const panes = layout.panes.map((pane) => {
    const entry: Record<string, unknown> = {
      name: pane.name,
      width: pane.width,
    };
    if (pane.priority !== undefined) entry.priority = pane.priority;
    if (pane.adapt !== undefined) entry.adapt = pane.adapt;
    if (pane.label !== undefined) entry.label = pane.label;
    return entry;
  });

  const shows: Record<string, LayoutBreakpoint> = {};
  if (layout.shows.two !== undefined) shows.two = layout.shows.two;
  if (layout.shows.three !== undefined) shows.three = layout.shows.three;

  const wire: Record<string, unknown> = {
    panes,
    home: layout.home,
  };
  if (Object.keys(shows).length > 0) wire.shows = shows;
  return JSON.stringify(wire);
};

/** Width rule of a named pane within a layout definition. */
export const paneWidthOf = (def: LayoutDefinition, pane: string): LayoutPaneWidth | undefined =>
  def.panes.find((entry) => entry.name === pane)?.width;
