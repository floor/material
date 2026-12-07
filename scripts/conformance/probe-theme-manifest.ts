// probe-theme-manifest.ts — the probe contract the binder, the dumper and the
// Sass sidecar read. This file is not imported by the package build.
//
// Colour and shape are runtime custom properties. The dumper loads the normal
// theme, then sets the probe properties on the fixture root last, so a theme
// init does not put the stock roles back.
//
// Typography is runtime only in a compile with $typescale-tokens: true
// (src/styles/_config.scss forwards the flag). The package build leaves the
// flag false, so those variables are absent there.
//
// State-layer opacity and elevation are compile-time map reads
// (v.state, f.get-state-opacity, f.get-elevation). Their probe values are
// declared here for the build flag. Until that flag compiles them, a computed
// opacity or box-shadow is not a probe reading.

/** Survey counts at c4d201142. The helper-count guard expects these figures. */
export const probeHelperGuard = {
  tree: "c4d201142d881d60cfc35042b448dbd2e24f7a97",
  sheets: 86,
  sites: 1323,
  runtime: 748,
  withTypeFlag: 887,
  buildOnly: 99,
  hardColours: 10,
  rawColorMix: 20,
  paintedShadows: 15,
  literalRadii: 75,
  typeExceptions: 14,
  currentColor: 52,
} as const;

export type ProbeKind = "colour" | "shape" | "typescale" | "state" | "elevation";

/**
 * One probe marker. `property` is the custom property or the longhand the
 * computed style is read from. `value` is exact. Two markers in the same kind
 * must not share a value: that is the collision guard.
 */
export type ProbeMarker = {
  kind: ProbeKind;
  /** Kebab role, shape step, typescale role, state name, or elevation level. */
  role: string;
  property: string;
  value: string;
};

/**
 * A sidecar row. The selector is the emitted CSS selector. The binder joins it
 * to a fixture part; this row does not invent one. `partWitness` is the
 * selector text the binder matches.
 */
export type ProbeSidecarRow = ProbeMarker & { selector: string; partWitness: string };

/** Shape steps v.$shape emits as --mtrl-sys-shape-corner-<step>, plus 0.01px. */
export const SHAPE_PROBE_PX = {
  none: "0.01px",
  "extra-small": "4.01px",
  small: "8.01px",
  medium: "12.01px",
  large: "16.01px",
  "large-increased": "20.01px",
  "extra-large": "28.01px",
  "extra-large-increased": "32.01px",
  "extra-extra-large": "48.01px",
  full: "9999.01px",
} as const;

/**
 * State opacities. Focus and pressed are both 0.1 in the stock map, so the
 * probe splits them. Not emitted until the build flag replaces $state.
 */
export const STATE_PROBE_OPACITY = {
  hover: "0.081",
  focus: "0.101",
  pressed: "0.102",
  dragged: "0.161",
} as const;

/**
 * Elevation probe shadows. Level 0 stays none. Each other level keeps the
 * stock layers and nudges only the first blur so the strings differ by 0.01px.
 * Not emitted until the build flag replaces $elevation.
 */
export const ELEVATION_PROBE_SHADOW = {
  "level-0": "none",
  "level-1": "0px 1px 2.01px rgba(0, 0, 0, 0.3), 0px 1px 3px 1px rgba(0, 0, 0, 0.15)",
  "level-2": "0px 1px 2.02px rgba(0, 0, 0, 0.3), 0px 2px 6px 2px rgba(0, 0, 0, 0.15)",
  "level-3": "0px 1px 3.01px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15)",
  "level-4": "0px 2px 3.02px rgba(0, 0, 0, 0.3), 0px 6px 10px 4px rgba(0, 0, 0, 0.15)",
  "level-5": "0px 4px 4.01px rgba(0, 0, 0, 0.3), 0px 8px 12px 6px rgba(0, 0, 0, 0.15)",
} as const;

const unique = (kind: string, values: readonly string[]) => {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw new Error(`probe collision in ${kind}: ${value}`);
    seen.add(value);
  }
};

unique("shape", Object.values(SHAPE_PROBE_PX));
unique("state", Object.values(STATE_PROBE_OPACITY));
unique("elevation", Object.values(ELEVATION_PROBE_SHADOW));

export const shapeProbeMarkers = (): ProbeMarker[] =>
  Object.entries(SHAPE_PROBE_PX).map(([role, value]) => ({
    kind: "shape",
    role,
    property: `--mtrl-sys-shape-corner-${role}`,
    value,
  }));

export const stateProbeMarkers = (): ProbeMarker[] =>
  Object.entries(STATE_PROBE_OPACITY).map(([role, value]) => ({
    kind: "state",
    role,
    property: "opacity",
    value,
  }));

export const elevationProbeMarkers = (): ProbeMarker[] =>
  Object.entries(ELEVATION_PROBE_SHADOW).map(([role, value]) => ({
    kind: "elevation",
    role,
    property: "box-shadow",
    value,
  }));

/**
 * Typography markers are one role's four metrics. Size, line-height and
 * tracking are the stock length plus 0.01px. Weight is the stock weight plus 1
 * (400 becomes 401). Family is the shared brand or plain variable and does not
 * name the role. Properties:
 * --mtrl-sys-typescale-<role>-font-size
 * --mtrl-sys-typescale-<role>-line-height
 * --mtrl-sys-typescale-<role>-letter-spacing
 * --mtrl-sys-typescale-<role>-font-weight
 */
export function typescaleProbeValue(stock: string, property: "font-size" | "line-height" | "letter-spacing" | "font-weight"): string {
  if (property === "font-weight") {
    if (!/^\d+$/.test(stock)) throw new Error(`probe weight is not an integer: ${stock}`);
    return String(Number(stock) + 1);
  }
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(stock);
  if (!match) throw new Error(`probe length is not px: ${stock}`);
  const nudged = Math.round((Number(match[1]) + 0.01) * 100) / 100;
  return `${nudged}px`;
}
