import { DEFAULT_BREAKPOINT_PROFILE, type BreakpointProfile } from "../../core/layout/breakpoints";
import { breakpointPx, isFlippableLayout, isUnnamedDefaultLayout, presetNameOf, type LayoutDefinition } from "./layouts";
import type { ScaffoldLayout } from "./types";

interface FitWidth {
  readonly standard: number;
  readonly large: number;
}

interface LayoutRow {
  readonly panes: readonly number[];
  readonly stacked: readonly { readonly ordinal: number; readonly requiresReflow: boolean }[];
  readonly fit: FitWidth;
}

export interface LayoutGeometry<Name extends string = string> {
  readonly definition: LayoutDefinition<Name>;
  readonly preset: ScaffoldLayout | undefined;
  /** Resolved breakpoint profile used for named thresholds and bands. */
  readonly breakpoints: BreakpointProfile;
  readonly flippable: boolean;
  readonly unnamed: boolean;
  readonly names: readonly Name[];
  readonly home: Name;
  readonly ordinals: ReadonlyMap<string, number>;
  /** One-pane and two-pane geometry, indexed by selected ordinal. */
  readonly rows: readonly (readonly LayoutRow[])[];
  readonly fixedWidths: readonly (FitWidth | null)[];
  /** Frame width that permits a two-pane row, independently of its fit. */
  readonly twoPaneMin: number | null;
  readonly navigationCutoff: number;
  readonly resize: { readonly kind: "split" | "fixed"; readonly controlled: number } | null;
  readonly controlledPane: Name | null;
}

export const FIXED_FLEX_MIN = 320;
export const PANE_GAP = 24;
const SINGLE_FIT = { standard: FIXED_FLEX_MIN, large: FIXED_FLEX_MIN };
const SPLIT_FIT = { standard: 440, large: 440 };
const STOCK_FIXED = { standard: 360, large: 412 };
const STANDARD_MARGINS = 48;

/** Geometry for the validated one- and two-pane definitions, in document order. */
export function planLayout<const Name extends string>(
  definition: LayoutDefinition<Name>,
  legacy: { readonly min?: number; readonly fixed?: number } = {},
  breakpoints: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE,
): LayoutGeometry<Name> {
  const { panes, home, shows } = definition;
  const preset = presetNameOf(definition);
  const overrides = preset ? legacy : {};
  const names = panes.map(pane => pane.name);
  const ordinals = new Map<string, number>(names.map((name, ordinal) => [name, ordinal]));
  const fixedWidths = panes.map(({ width }) => {
    if (width === "flex") return null;
    const fixed = overrides.fixed ?? width;
    return fixed === "fixed" ? STOCK_FIXED : { standard: fixed, large: fixed };
  });
  const controlled = fixedWidths.findIndex(width => width !== null);
  const fixed = fixedWidths[controlled];
  const pair = panes.length === 2;
  const pairFit = fixed ? { standard: fixed.standard + PANE_GAP + FIXED_FLEX_MIN, large: fixed.large + PANE_GAP + FIXED_FLEX_MIN } : SPLIT_FIT;
  const twoPaneMin = pair
    ? overrides.min ?? breakpointPx(shows.two, fixed ? breakpoints.expanded : breakpoints.medium, breakpoints)
    : null;
  const rows = panes.map((_, selected) => {
    const stacked = panes.flatMap(({ adapt }, ordinal) =>
      ordinal === selected || adapt === "hide" ? [] : [{ ordinal, requiresReflow: adapt === undefined }],
    );
    const single = { panes: [selected], stacked, fit: SINGLE_FIT };
    return pair ? [single, { panes: [0, 1], stacked: [], fit: pairFit }] : [single];
  });
  const resize = pair ? (controlled < 0 ? { kind: "split", controlled: 0 } as const : { kind: "fixed", controlled } as const) : null;
  return {
    definition,
    preset,
    breakpoints,
    flippable: isFlippableLayout(definition),
    unnamed: isUnnamedDefaultLayout(definition),
    names,
    home,
    ordinals,
    rows,
    fixedWidths,
    twoPaneMin,
    navigationCutoff: twoPaneMin === null ? Infinity : Math.max(twoPaneMin, pairFit.standard + STANDARD_MARGINS),
    resize,
    controlledPane: resize ? names[resize.controlled]! : null,
  };
}
