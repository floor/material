import type { ScaffoldSize } from "./types";

interface GeometryDefinition<Name extends string> {
  readonly panes: readonly {
    readonly name: Name;
    readonly width: "flex" | "fixed" | number;
    readonly adapt?: "hide" | "reflow";
  }[];
  readonly home: Name;
  readonly shows: { readonly two?: ScaffoldSize | number };
}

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
}

const FRAME_BREAKPOINTS: Readonly<Record<ScaffoldSize, number>> = {
  compact: 0,
  medium: 600,
  expanded: 840,
  large: 1200,
  "extra-large": 1600,
};

const SINGLE_FIT = { standard: 320, large: 320 };
const SPLIT_FIT = { standard: 440, large: 440 };
const STOCK_FIXED = { standard: 360, large: 412 };
const GAP = 24;
const STANDARD_MARGINS = 48;

/** Geometry for the validated one- and two-pane definitions, in document order. */
export function planLayout<const Name extends string>(
  definition: GeometryDefinition<Name>,
  legacy: { readonly min?: number; readonly fixed?: number } = {},
): LayoutGeometry<Name> {
  const { panes, home, shows } = definition;
  const names = panes.map(pane => pane.name);
  const ordinals = new Map<string, number>(names.map((name, ordinal) => [name, ordinal]));
  const fixedWidths = panes.map(({ width }) => {
    if (width === "flex") return null;
    const fixed = legacy.fixed ?? width;
    return fixed === "fixed" ? STOCK_FIXED : { standard: fixed, large: fixed };
  });
  const controlled = fixedWidths.findIndex(width => width !== null);
  const fixed = fixedWidths[controlled];
  const pair = panes.length === 2;
  const pairFit = fixed ? { standard: fixed.standard + GAP + SINGLE_FIT.standard, large: fixed.large + GAP + SINGLE_FIT.large } : SPLIT_FIT;
  const twoPaneMin = pair
    ? legacy.min ?? (typeof shows.two === "number" ? shows.two : FRAME_BREAKPOINTS[shows.two ?? (fixed ? "expanded" : "medium")])
    : null;
  const rows = panes.map((_, selected) => {
    const stacked = panes.flatMap(({ adapt }, ordinal) =>
      ordinal === selected || adapt === "hide" ? [] : [{ ordinal, requiresReflow: adapt === undefined }],
    );
    const single = { panes: [selected], stacked, fit: SINGLE_FIT };
    return pair ? [single, { panes: [0, 1], stacked: [], fit: pairFit }] : [single];
  });
  return {
    names,
    home,
    ordinals,
    rows,
    fixedWidths,
    twoPaneMin,
    navigationCutoff: twoPaneMin === null ? Infinity : Math.max(twoPaneMin, pairFit.standard + STANDARD_MARGINS),
    resize: pair ? (controlled < 0 ? { kind: "split", controlled: 0 } : { kind: "fixed", controlled }) : null,
  };
}
