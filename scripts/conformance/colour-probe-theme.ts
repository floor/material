// colour-probe-theme.ts — a fixture-only colour theme applied at runtime.
//
// t.color and t.alpha in abstract/_theme.scss emit var(--mtrl-sys-color-*)
// and a color-mix on that variable. The real schemes give several roles the
// same hex, so a computed colour cannot name its role. This theme gives every
// role a unique hex and the fixture page sets the custom properties. No
// library rebuild: shape, state and the typescale maps are compile-time
// literals and stay out of this file.
//
// The reference resolver names an applicable colour as the PascalCase role
// (OnPrimary). A superseded token keeps the raw md.sys.color path. probeHexFor
// accepts either spelling.

import { THEME_ROLES } from "../../src/core/theme/tokens";
import { parseColour } from "./matrix-colours";

/**
 * Roles the stylesheets paint that are outside the M3 scheme list in
 * THEME_ROLES. surface-tint is already in that list, so the catalogue role
 * SurfaceTint is covered there.
 */
const LIBRARY_COLOUR_ROLES = [
  "success", "on-success", "warning", "on-warning", "info", "on-info",
] as const;

/** Every role this probe paints, kebab-case, in a stable order. */
export const COLOUR_PROBE_ROLES = [
  ...THEME_ROLES,
  ...LIBRARY_COLOUR_ROLES,
] as const;

const pascal = (value: string) =>
  value.split("-").map(part => part.charAt(0).toUpperCase() + part.slice(1)).join("");

const channelsFor = (index: number): [number, number, number] => {
  // 1-based, and each channel stays in 40..231. The triples are unique for
  // the role list; a collision fails the theme rather than aliasing two roles.
  const n = index + 1;
  return [
    40 + ((n * 47) % 192),
    40 + ((n * 91) % 192),
    40 + ((n * 151) % 192),
  ];
};

const hexFor = (index: number): string =>
  "#" + channelsFor(index).map(channel => channel.toString(16).padStart(2, "0")).join("").toUpperCase();

export type ColourProbeTheme = {
  /** kebab role → #RRGGBB */
  hexByRole: Readonly<Record<string, string>>;
  /** #RRGGBB → kebab role */
  roleByHex: Readonly<Record<string, string>>;
  /** PascalCase role, as the resolver names an applicable colour, → #RRGGBB */
  hexByResolverRole: Readonly<Record<string, string>>;
  /** One declaration per role, for a style tag on the fixture page. */
  declarations: string;
};

const buildTheme = (): ColourProbeTheme => {
  const hexByRole: Record<string, string> = {};
  const roleByHex: Record<string, string> = {};
  const hexByResolverRole: Record<string, string> = {};
  const lines: string[] = [];
  COLOUR_PROBE_ROLES.forEach((role, index) => {
    const hex = hexFor(index);
    if (roleByHex[hex]) throw new Error(`colour probe collision: ${role} and ${roleByHex[hex]} both ${hex}`);
    hexByRole[role] = hex;
    roleByHex[hex] = role;
    hexByResolverRole[pascal(role)] = hex;
    lines.push(`--mtrl-sys-color-${role}: ${hex};`);
  });
  return { hexByRole, roleByHex, hexByResolverRole, declarations: lines.join("\n") };
};

export const colourProbeTheme: ColourProbeTheme = buildTheme();

/** The probe hex for a resolver colour value, either PascalCase or md.sys.color.<role>. */
export function probeHexFor(resolverValue: string): string | undefined {
  if (resolverValue.startsWith("md.sys.color.")) {
    return colourProbeTheme.hexByRole[resolverValue.slice("md.sys.color.".length)];
  }
  return colourProbeTheme.hexByResolverRole[resolverValue];
}

type StyleTarget = { style: { setProperty(name: string, value: string): void } };

/** Set every probe colour on the fixture root. Inline style beats the shipped theme. */
export function applyColourProbe(target: StyleTarget): void {
  for (const [role, hex] of Object.entries(colourProbeTheme.hexByRole)) {
    target.style.setProperty(`--mtrl-sys-color-${role}`, hex);
  }
}

export type ProbeColourReading = { role: string; resolverRole: string; opacity: number };

/**
 * Map a computed colour back to its role. color-mix against transparent keeps
 * the role's RGB and changes only the alpha, which is how t.alpha is read.
 */
export function roleForProbeColour(computed: string): ProbeColourReading | undefined {
  const { hex, opacity } = parseColour(computed);
  if (opacity === 0) return;
  const role = colourProbeTheme.roleByHex[hex];
  if (!role) return;
  return { role, resolverRole: pascal(role), opacity };
}
