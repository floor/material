#!/usr/bin/env bun
// scripts/generate-themes.ts
/**
 * Generates mtrl's seed themes from Google's material-color-utilities
 * Every theme listed here is written to
 * `src/styles/themes/_<name>.scss` through the `create-theme` mixin, light and
 * dark, with exactly the baseline theme's colour roles (no `-rgb` twins).
 * The role-to-token mapping is `schemeToTokens` (src/core/theme), the same
 * function md3.io's theme builder calls, so the two cannot drift.
 *
 * material-color-utilities is a devDependency: this script and the tests use
 * it; nothing in the package imports it.
 *
 * A test regenerates the files and fails if the committed ones differ, so edit
 * this list and run the script, never the generated files:
 *
 *   bun run themes:generate
 *
 * The same script also emits the built-in themes' origin metadata into
 * `src/core/theme/index.ts` (below). That emission derives from this list and
 * the catalogue constants alone — no palette is generated to obtain it:
 *
 *   bun run themes:origins        rewrite the metadata region only
 *   bun run themes:origins:check  compare it without writing
 */

import {
  DynamicScheme,
  Hct,
  SchemeContent,
  SchemeExpressive,
  SchemeFidelity,
  SchemeFruitSalad,
  SchemeMonochrome,
  SchemeNeutral,
  SchemeRainbow,
  SchemeTonalSpot,
  SchemeVibrant,
  TonalPalette,
  Variant,
  argbFromHex,
  hexFromArgb,
} from "@material/material-color-utilities";
import { readFileSync, readdirSync } from "node:fs";
import { compileString, Logger } from "sass";
import { schemeToTokens, THEME_ROLES } from "../src/core/theme";
import "../src/theme";
import { MaterialDynamicColors } from "../src/theme/vendor/dynamiccolor/material_dynamic_colors";

export const STATUS_ROLES = ["success", "on-success", "warning", "on-warning", "info", "on-info"] as const;
const statusProto = MaterialDynamicColors.prototype as unknown as Record<string, () => { getArgb(scheme: unknown): number }>;
export function statusRolesArgb(scheme: DynamicScheme, primaryArgb?: number): Record<(typeof STATUS_ROLES)[number], number> {
  const s = primaryArgb !== undefined ? { __proto__: scheme, primaryPalette: { tone: () => primaryArgb } } : scheme;
  return Object.fromEntries(STATUS_ROLES.map((r) => [r, statusProto[camel(r)]!().getArgb(s)])) as Record<(typeof STATUS_ROLES)[number], number>;
}

/** M3's baseline seed, the source of `baseline` and of the eight variants */
export const BASELINE_SEED = "#6750A4";

export type VariantName =
  | "tonal-spot" | "neutral" | "vibrant" | "expressive" | "fidelity"
  | "content" | "monochrome" | "rainbow" | "fruit-salad";

export interface ThemeSpec {
  name: string;
  /** One line for the file header: what the theme is */
  description: string;
  seed: string;
  variant: VariantName;
  /** M3 contrast level: 0 standard, 0.5 medium, 1 high */
  contrast?: number;
  /**
   * The theme's light primary colour when hand-authored, used as the
   * harmonisation target for status seeds so they harmonise toward the
   * displayed primary.
   */
  primary?: string;
  /**
   * A custom secondary colour, for a two-colour theme: its hue and chroma
   * become the secondary palette, so the pairing survives with M3's tones
   */
  secondary?: string;
  /** A custom tertiary colour: preserve its hue and chroma with M3's tones. */
  tertiary?: string;
  /**
   * Shipped only as `material/themes/<name>`, not in the full stylesheet: an app
   * pays for it only by importing it
   */
  standalone?: boolean;
}

const VARIANTS = ["neutral", "vibrant", "expressive", "fidelity", "content", "monochrome", "rainbow", "fruit-salad"] as const;
const TITLE: Record<VariantName, string> = {
  "tonal-spot": "Tonal Spot", neutral: "Neutral", vibrant: "Vibrant", expressive: "Expressive",
  fidelity: "Fidelity", content: "Content", monochrome: "Monochrome", rainbow: "Rainbow", "fruit-salad": "Fruit Salad",
};

export const THEMES: ThemeSpec[] = [
  // The eight M3 dynamic-scheme variants other than Tonal Spot, from the
  // baseline seed. Tonal Spot itself is `baseline` (ΔE00 1.31).
  ...VARIANTS.map((variant): ThemeSpec => ({
    name: variant,
    description: `M3's ${TITLE[variant]} scheme variant, from the baseline seed ${BASELINE_SEED}.`,
    seed: BASELINE_SEED,
    variant,
    standalone: true,
  })),
  // The audited themes, regenerated from their seeds: the hand-set
  // values failed contrast or drifted from M3's tones.
  { name: "desert", description: "Road Runner desert: sand, with a sky-blue secondary.", seed: "#9a7a3e", secondary: "#4a87c4", variant: "tonal-spot" },
  { name: "summer", description: "Summer: mid blue, with a sunflower-yellow secondary.", seed: "#4196cb", secondary: "#f3c649", variant: "tonal-spot" },
  { name: "brownbeige", description: "Espresso brown, with a beige secondary.", seed: "#3e2723", secondary: "#d7cdb7", variant: "tonal-spot" },
  { name: "sageivory", description: "Sage, with an ivory secondary.", seed: "#7d8c73", secondary: "#f0ecd5", variant: "tonal-spot" },
  { name: "tealcaramel", description: "Petrol teal, with a caramel secondary.", seed: "#2b4d56", secondary: "#9a6433", variant: "tonal-spot" },
  // M3's high-contrast scheme: every text pair at 7:1 or more.
  { name: "highcontrast", description: `M3 high contrast (contrastLevel 1.0) from the baseline seed ${BASELINE_SEED}.`, seed: BASELINE_SEED, variant: "tonal-spot", contrast: 1 },
];

const SCHEMES: Record<VariantName, new (source: Hct, isDark: boolean, contrast: number) => DynamicScheme> = {
  "tonal-spot": SchemeTonalSpot, neutral: SchemeNeutral, vibrant: SchemeVibrant, expressive: SchemeExpressive,
  fidelity: SchemeFidelity, content: SchemeContent, monochrome: SchemeMonochrome, rainbow: SchemeRainbow,
  "fruit-salad": SchemeFruitSalad,
};

const VARIANT_ENUM: Record<VariantName, Variant> = {
  "tonal-spot": Variant.TONAL_SPOT, neutral: Variant.NEUTRAL, vibrant: Variant.VIBRANT, expressive: Variant.EXPRESSIVE,
  fidelity: Variant.FIDELITY, content: Variant.CONTENT, monochrome: Variant.MONOCHROME, rainbow: Variant.RAINBOW,
  "fruit-salad": Variant.FRUIT_SALAD,
};

const camel = (role: string): string => role.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The scheme material-color-utilities builds for a theme, in one mode */
export const schemeFor = (spec: ThemeSpec, isDark: boolean): DynamicScheme => {
  const source = Hct.fromInt(argbFromHex(spec.seed));
  const contrast = spec.contrast ?? 0;
  const attachPrimary = (scheme: DynamicScheme): DynamicScheme => {
    if (spec.primary) (scheme as DynamicScheme & { primaryArgb?: number }).primaryArgb = argbFromHex(spec.primary);
    return scheme;
  };
  if (!spec.secondary && !spec.tertiary) return attachPrimary(new SCHEMES[spec.variant](source, isDark, contrast));
  const base = new SCHEMES[spec.variant](source, isDark, contrast);
  return attachPrimary(new DynamicScheme({
    sourceColorHct: source,
    variant: VARIANT_ENUM[spec.variant],
    contrastLevel: contrast,
    isDark,
    primaryPalette: base.primaryPalette,
    secondaryPalette: spec.secondary ? TonalPalette.fromInt(argbFromHex(spec.secondary)) : base.secondaryPalette,
    tertiaryPalette: spec.tertiary ? TonalPalette.fromInt(argbFromHex(spec.tertiary)) : base.tertiaryPalette,
    neutralPalette: base.neutralPalette,
    neutralVariantPalette: base.neutralVariantPalette,
    errorPalette: base.errorPalette,
  }));
};

/** A scheme's colours by role, as hex (47 M3 scheme roles plus 6 harmonised status roles). */
export const rolesOf = (scheme: DynamicScheme): Record<string, string> => {
  const status = statusRolesArgb(
    scheme as unknown as Parameters<typeof statusRolesArgb>[0],
    (scheme as DynamicScheme & { primaryArgb?: number }).primaryArgb,
  );
  return {
    ...Object.fromEntries(STATUS_ROLES.map((role) => [role, hexFromArgb(status[role])])),
    ...Object.fromEntries(THEME_ROLES.map((role) => {
      const argb = (scheme as unknown as Record<string, number>)[camel(role === "surface-tint" ? "primary" : role)];
      if (typeof argb !== "number") throw new Error(`material-color-utilities has no ${camel(role)}`);
      return [role, hexFromArgb(argb)];
    })),
  };
};

const declarations = (tokens: Record<string, string>, indent: string): string =>
  Object.entries(tokens).map(([name, value]) => `${indent}${name}: ${value};`).join("\n");

const CONTRAST_START = "// contrast roles: generated, do not edit";
const CONTRAST_HEADER = "// Medium/high contrast: ";

type ModeTokens = { light: Record<string, string>; dark: Record<string, string> };

/** A theme's 6 harmonised status tokens and 46 M3 scheme tokens, light and dark. */
export const tokensFor = (spec: ThemeSpec): ModeTokens => {
  const lightRoles = rolesOf(schemeFor(spec, false));
  const darkRoles = rolesOf(schemeFor(spec, true));
  const m3 = schemeToTokens({ light: lightRoles, dark: darkRoles }, { prefix: "#{$prefix}" });
  // The host theme mixin declares this alias once for both modes and their
  // contrast overlays. Emitting a hex here would freeze the standard colour.
  delete m3.light["--#{$prefix}-sys-color-surface-tint"];
  delete m3.dark["--#{$prefix}-sys-color-surface-tint"];
  const status = (roles: Record<string, string>) =>
    Object.fromEntries(STATUS_ROLES.map((role) => [`--#{$prefix}-sys-color-${role}`, roles[role]]));
  return {
    light: { ...status(lightRoles), ...m3.light },
    dark: { ...status(darkRoles), ...m3.dark },
  };
};

/** Read the actual kept standard, including mixins and light values reused in dark. */
export const standardTokens = (name: string, source: string): ModeTokens => {
  const css = compileString(source.split(CONTRAST_START)[0], {
    loadPaths: ["src/styles/themes"], logger: Logger.silent,
  }).css;
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const read = (selector: string) => Object.fromEntries(
    [...(blocks.find(([, sel]) => sel.trim() === selector)?.[2] ?? "")
      .matchAll(/--mtrl-sys-color-([a-z-]+):\s*(#[a-f\d]{3,6})\b/gi)]
      .map(([, role, value]) => [`--#{$prefix}-sys-color-${role}`,
        (value.length === 4 ? "#" + [...value.slice(1)].map(c => c + c).join("") : value).toLowerCase()]),
  );
  const light = read(name === "baseline" ? ":where(:root)" : `[data-theme=${name}]`);
  const inherited = name === "baseline" ? { light: {}, dark: {} }
    : standardTokens("baseline", readFileSync("src/styles/themes/_baseline.scss", "utf8"));
  return {
    light: { ...inherited.light, ...light },
    dark: { ...inherited.dark, ...light, ...read(name === "baseline" ? ":where(.dark-theme)" : `[data-theme=${name}][data-theme-mode=dark]`) },
  };
};

/** Only differences from this mode's standard; equal medium/high values share a rule. */
export const renderContrast = (spec: ThemeSpec, standard: ModeTokens = tokensFor(spec)): string => {
  const levels = [0.5, 1].map(contrast => tokensFor({ ...spec, contrast }));
  const maps = levels.map(tokens => Object.fromEntries((["light", "dark"] as const).map(mode => [mode,
    Object.fromEntries(Object.entries(tokens[mode]).filter(([token, value]) => {
      if (!standard[mode][token]) throw new Error(`${spec.name} ${mode}: missing standard ${token}`);
      return value !== standard[mode][token];
    })),
  ])) as ModeTokens);
  const modeMap = (tokens: Record<string, string>) => Object.entries(tokens)
    .map(([token, value]) => `            ${token.replace("--#{$prefix}-sys-color-", "")}: ${value},`).join("\n");
  return CONTRAST_START + `
@include create-theme-contrast("${spec.name}", (
${maps.map((tokens, index) => `    ${index === 0 ? "medium" : "high"}: (
        light: (
${modeMap(tokens.light)}
        ),
        dark: (
${modeMap(tokens.dark)}
        ),
    ),`).join("\n")}
));
`;
};

/** One generated theme's standard, medium and high SCSS. */
export const renderTheme = (spec: ThemeSpec): string => {
  const tokens = tokensFor(spec);
  const origin = [
    `seed ${spec.seed}`,
    `variant ${TITLE[spec.variant]}`,
    ...(spec.secondary ? [`secondary ${spec.secondary}`] : []),
    ...(spec.tertiary ? [`tertiary ${spec.tertiary}`] : []),
    ...(spec.contrast ? [`contrastLevel ${spec.contrast.toFixed(1)}`] : []),
  ].join(", ");
  return `// src/styles/themes/_${spec.name}.scss
// ${spec.description}
// Generated by scripts/generate-themes.ts (${origin}) with
// material-color-utilities: do not edit, change the script and regenerate.
@use "../abstract/base" as *;
@use "base-theme" as *;

@include create-theme("${spec.name}") {
    // Success, warning and info, harmonised to this theme's primary and
    // resolved at its contrast level; the scheme's own roles, error family
    // included, follow.
${declarations(tokens.light, "    ")}

    &[data-theme-mode="dark"] {
${declarations(tokens.dark, "        ")}
    }
}

${renderContrast(spec, tokens)}`;
};

/**
 * The hand-kept themes: their colours are set by hand and stay (an
 * audit found them M3-faithful). Only their fixed roles are generated, from
 * the theme's own primary, secondary and tertiary.
 */
export const KEPT_THEMES = ["ocean", "forest", "spring", "sunset", "autumn"];

const FIXED_START = "    // fixed roles: generated, do not edit";
const FIXED_END = "    // end of fixed roles";

/**
 * M3's fixed roles from key colours: tones 90, 80, 10 and 30 of the palette
 * each colour keys (as Compose's baseline has them: Primary90 #EADDFF, …).
 * The same in light and dark.
 */
export const fixedRoles = (keys: { primary: string; secondary: string; tertiary: string }): Record<string, string> =>
  Object.fromEntries((["primary", "secondary", "tertiary"] as const).flatMap((group) => {
    const palette = TonalPalette.fromInt(argbFromHex(keys[group]));
    return [
      [`${group}-fixed`, hexFromArgb(palette.tone(90))],
      [`${group}-fixed-dim`, hexFromArgb(palette.tone(80))],
      [`on-${group}-fixed`, hexFromArgb(palette.tone(10))],
      [`on-${group}-fixed-variant`, hexFromArgb(palette.tone(30))],
    ];
  }));

const SURFACE_VARIANT = "generated: neutral variant tone";

/**
 * M3's surface-variant for a kept theme: tones 90 (light) and 30 (dark) of its
 * neutral variant palette, keyed from its own light on-surface-variant (tone 30
 * of that palette), as Compose's baseline has it (NeutralVariant90, NeutralVariant30).
 */
export const surfaceVariant = (onSurfaceVariant: string): { light: string; dark: string } => {
  const palette = TonalPalette.fromInt(argbFromHex(onSurfaceVariant));
  return { light: hexFromArgb(palette.tone(90)), dark: hexFromArgb(palette.tone(30)) };
};

/** Writes surface-variant after the on-surface-variant line of one mode's block */
const withSurfaceVariant = (block: string, hex: string, tone: number): string => {
  const line = `--#{$prefix}-sys-color-surface-variant: ${hex}; // ${SURFACE_VARIANT} ${tone}`;
  const existing = block.match(/([ \t]*)--#\{\$prefix\}-sys-color-surface-variant:[^\n]*/);
  if (existing) return block.replace(existing[0], `${existing[1]}${line}`);
  const anchor = block.match(/\n([ \t]*)(--#\{\$prefix\}-sys-color-on-surface-variant:[^\n]*)\n/);
  if (!anchor || anchor.index === undefined) throw new Error("kept theme has no on-surface-variant");
  const at = anchor.index + anchor[0].length;
  return `${block.slice(0, at)}${anchor[1]}${line}\n${block.slice(at)}`;
};

/** Updates status-colors-light / status-colors-dark in a kept theme with its harmonised status colours. */
const withStatusColors = (source: string): string => {
  const split = source.indexOf('&[data-theme-mode="dark"]');
  const lightBlock = source.slice(0, split);
  const key = (role: string): string => {
    const match = lightBlock.match(new RegExp(`--#\\{\\$prefix\\}-sys-color-${role}:\\s*(#[0-9a-fA-F]{6})`));
    if (!match) throw new Error(`kept theme has no light ${role}`);
    return match[1].toLowerCase();
  };
  const comments = source.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)?.join("\n") ?? "";
  const seed = comments.match(/\bseed color\s+(#[a-f\d]{6})\b/i)?.[1] ?? key("primary");
  const spec: ThemeSpec = {
    name: "",
    description: "",
    seed,
    primary: key("primary"),
    secondary: key("secondary"),
    tertiary: key("tertiary"),
    variant: "tonal-spot",
  };
  const lightRoles = rolesOf(schemeFor(spec, false));
  const darkRoles = rolesOf(schemeFor(spec, true));
  const lightCall = `@include status-colors-light($success: ${lightRoles.success}, $warning: ${lightRoles.warning}, $info: ${lightRoles.info});`;
  const darkCall = `@include status-colors-dark($success: ${darkRoles.success}, $on-success: ${darkRoles["on-success"]}, $warning: ${darkRoles.warning}, $on-warning: ${darkRoles["on-warning"]}, $info: ${darkRoles.info}, $on-info: ${darkRoles["on-info"]});`;
  return source
    .replace(/@include status-colors-light\([^)]*\);/, lightCall)
    .replace(/@include status-colors-dark\([^)]*\);/, darkCall);
};

/** A kept theme with its generated roles written from its own colours: the fixed roles, surface-variant and harmonised status roles */
export const renderKept = (source: string): string => {
  const withFixed = withStatusColors(renderFixed(source));
  const split = withFixed.indexOf('&[data-theme-mode="dark"]');
  const onSurfaceVariant = withFixed.slice(0, split).match(/--#\{\$prefix\}-sys-color-on-surface-variant:\s*(#[0-9a-fA-F]{6})/);
  if (!onSurfaceVariant) throw new Error("kept theme has no light on-surface-variant");
  const tones = surfaceVariant(onSurfaceVariant[1]);
  return withSurfaceVariant(withFixed.slice(0, split), tones.light, 90) + withSurfaceVariant(withFixed.slice(split), tones.dark, 30);
};

/** A kept theme with its fixed-roles block written from its own key colours */
const renderFixed = (source: string): string => {
  const light = source.slice(0, source.indexOf('&[data-theme-mode="dark"]'));
  const key = (role: string): string => {
    const match = light.match(new RegExp(`--#\\{\\$prefix\\}-sys-color-${role}:\\s*(#[0-9a-fA-F]{6})`));
    if (!match) throw new Error(`kept theme has no light ${role}`);
    return match[1];
  };
  const block = [
    FIXED_START,
    "    // (tones 90, 80, 10, 30 of this theme's primary, secondary and tertiary;",
    "    // the same in dark, so declared once)",
    ...Object.entries(fixedRoles({ primary: key("primary"), secondary: key("secondary"), tertiary: key("tertiary") }))
      .map(([role, hex]) => `    --#{$prefix}-sys-color-${role}: ${hex};`),
    FIXED_END,
  ].join("\n");
  const start = source.indexOf(FIXED_START);
  if (start >= 0) {
    const end = source.indexOf(FIXED_END, start) + FIXED_END.length;
    return source.slice(0, start) + block + source.slice(end);
  }
  // First time: after the light tertiary group
  const anchor = source.match(/\n([ \t]*--#\{\$prefix\}-sys-color-on-tertiary-container:[^\n]*)\n/);
  if (!anchor || anchor.index === undefined) throw new Error("kept theme has no light on-tertiary-container");
  const at = anchor.index + anchor[0].length;
  return `${source.slice(0, at)}\n${block}\n${source.slice(at)}`;
};

/** All hand-authored themes, including the still-shipped deprecated themes. */
export const HAND_THEMES = readdirSync("src/styles/themes")
  .filter((file) => /^_[a-z-]+\.scss$/.test(file) && !["_index.scss", "_base-theme.scss"].includes(file))
  .map((file) => file.slice(1, -5))
  .filter((name) => !THEMES.some((spec) => spec.name === name));

/** Shared contrast inputs for generation and browser checks of a hand-made theme. */
export const handThemeSpec = (name: string, source: string, standard = standardTokens(name, source)): ThemeSpec => {
  const key = (role: string): string => {
    const color = standard.light[`--#{$prefix}-sys-color-${role}`];
    if (!color) throw new Error(`${name}: hand-made theme has no clear light ${role}`);
    return color;
  };
  const comments = source.split(CONTRAST_START)[0].match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)?.join("\n") ?? "";
  const seed = comments.match(/\bseed color\s+(#[a-f\d]{6})\b/i)?.[1] ?? key("primary");
  return { name, description: "", seed, primary: key("primary"), secondary: key("secondary"), tertiary: key("tertiary"), variant: "tonal-spot" };
};

/** Keep the entire standard source intact; replace only generated contrast blocks. */
export const renderHandContrast = (name: string, source: string): string => {
  const original = source.split(CONTRAST_START)[0].trimEnd() + "\n";
  const standard = KEPT_THEMES.includes(name) ? renderKept(original) : original;
  const tokens = standardTokens(name, standard);
  const spec = handThemeSpec(name, standard, tokens);
  const header = `${CONTRAST_HEADER}Tonal Spot from seed ${spec.seed}, secondary from ${spec.secondary}, tertiary from ${spec.tertiary}.`;
  const withoutHeader = standard.split("\n").filter((line) => !line.startsWith(CONTRAST_HEADER));
  withoutHeader.splice(1, 0, header);
  return withoutHeader.join("\n") + "\n" + renderContrast(spec, tokens);
};

/** Every generated file, by path */
export const renderThemes = (): Record<string, string> => ({
  ...Object.fromEntries(THEMES.map((spec) => [`src/styles/themes/_${spec.name}.scss`, renderTheme(spec)])),
  ...Object.fromEntries(HAND_THEMES.map((name) => {
    const path = `src/styles/themes/_${name}.scss`;
    return [path, renderHandContrast(name, readFileSync(path, "utf8"))];
  })),
});

/**
 * Origin metadata for `src/core/theme`: the development-side catalogue. The
 * generated rows derive from THEMES, the same list that writes the palettes;
 * the baseline and authored rows are declared here. `authoredSeedComments`
 * validates those declared seeds read-only against the authored sources' own
 * `seed color` comments, so a documented seed cannot drift and an undocumented
 * one stays `null` instead of inheriting a computed value (autumn's header
 * says `#795548` only because the generator falls back to the palette's
 * primary; that is not an original seed and must not become one).
 */
export const BASELINE_THEME_NAME = "baseline";

/** The authored themes' documented source seeds; `null` where none is recorded. */
export const AUTHORED_ORIGIN_SEEDS: Readonly<Record<string, string | null>> = {
  autumn: null,
  forest: "#4b5d3a",
  ocean: "#006c9c",
  spring: "#76d275",
  sunset: "#d35400",
};

/** The documented source seed of an authored theme, from its own standard-block comments, or `null`. */
export const authoredSeedComments = (name: string): string | null => {
  const source = readFileSync(`src/styles/themes/_${name}.scss`, "utf8");
  const comments = source.split(CONTRAST_START)[0].match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)?.join("\n") ?? "";
  return comments.match(/\bseed color\s+(#[a-f\d]{6})\b/i)?.[1].toLowerCase() ?? null;
};

/**
 * Every shipped theme name, classified for origin metadata. The authored class
 * comes from the directory (HAND_THEMES minus the baseline), so a newly added
 * hand-authored theme without a catalogue entry is rejected here rather than
 * guessed, and a catalogue entry without a theme is a stale seed.
 */
export const themeOriginNames = (): { baseline: string; generated: string[]; authored: string[] } => {
  // Sorted: readdir order is the filesystem's, and the emitted region must be
  // the same text on every machine that regenerates it.
  const authored = HAND_THEMES.filter((name) => name !== BASELINE_THEME_NAME).sort();
  const unclassified = authored.filter((name) => !(name in AUTHORED_ORIGIN_SEEDS));
  if (unclassified.length) throw new Error(`theme(s) without an origin classification: ${unclassified.join(", ")}`);
  const stale = Object.keys(AUTHORED_ORIGIN_SEEDS).filter((name) => !authored.includes(name));
  if (stale.length) throw new Error(`origin catalogue names no shipped theme: ${stale.join(", ")}`);
  return { baseline: BASELINE_THEME_NAME, generated: THEMES.map((spec) => spec.name), authored };
};

const ORIGIN_START = "// theme origin metadata: generated by scripts/generate-themes.ts, do not edit.";
const ORIGIN_END = "// end of theme origin metadata";

const originHex = (value: string): string => {
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error(`origin seed is not #rrggbb: ${value}`);
  return value.toLowerCase();
};

/**
 * The delimited origin-metadata block of `src/core/theme/index.ts`, as text.
 * Deterministic: the same THEMES and catalogue always emit the same block, so
 * the provenance test can compare it without writing anything.
 */
export const renderThemeOrigins = (): string => {
  const { baseline, generated, authored } = themeOriginNames();
  const generatedRow = (spec: ThemeSpec): string => {
    const fields = [
      'kind: "generated"',
      `seed: ${spec.seed === BASELINE_SEED ? "BASELINE_SEED" : `"${originHex(spec.seed)}"`}`,
      `variant: "${spec.variant}"`,
      `contrast: ${spec.contrast ?? 0}`,
      ...(spec.secondary ? [`secondary: "${originHex(spec.secondary)}"`] : []),
      ...(spec.tertiary ? [`tertiary: "${originHex(spec.tertiary)}"`] : []),
    ];
    return `  "${spec.name}": /*#__PURE__*/ Object.freeze({ ${fields.join(", ")} }),`;
  };
  const authoredRow = (name: string): string => {
    const seed = AUTHORED_ORIGIN_SEEDS[name];
    return `  "${name}": /*#__PURE__*/ Object.freeze({ kind: "authored", seed: ${seed === null ? "null" : `"${originHex(seed)}"`}, variant: null, contrast: null }),`;
  };
  const names = [baseline, ...generated, ...authored];
  const nameUnion = names.map((name) => `  | "${name}"`).join("\n");
  return `${ORIGIN_START}
// Provenance of every built-in colour theme: how each standard palette came to
// be, as data. It is not a recipe for regenerating a palette (an authored
// palette is not promised to reproduce from one seed), not an active-theme
// detector, and not a contrast API. bun run themes:origins rewrites this block.

/** M3's baseline seed colour: the source of the baseline theme and of the eight scheme variants. */
export const BASELINE_SEED = "#6750a4";

/** The dynamic-scheme recipe a generated theme's standard palette was built with. */
export type ThemeOriginVariant =
  | "tonal-spot" | "neutral" | "vibrant" | "expressive" | "fidelity"
  | "content" | "monochrome" | "rainbow" | "fruit-salad";

/**
 * A theme whose standard palette the generator builds from a seed. \`contrast\`
 * is the generation input of the default block (0 standard, 1 high), not the
 * page's effective level; \`secondary\` and \`tertiary\` are the extra seed inputs
 * a two-colour theme carries.
 */
export interface GeneratedThemeOrigin {
  /** The record discriminant: this palette was generated. */
  readonly kind: "generated";
  /** Source colour, lowercase \`#rrggbb\`. */
  readonly seed: string;
  readonly variant: ThemeOriginVariant;
  readonly contrast: number;
  readonly secondary?: string;
  readonly tertiary?: string;
}

/**
 * The baseline theme. Its standard palette is maintained as the published
 * token table; the seed describes its documented association, and this
 * metadata does not promise the table regenerates from it.
 */
export interface BaselineThemeOrigin {
  /** The record discriminant: the maintained baseline palette. */
  readonly kind: "baseline";
  readonly seed: "#6750a4";
  readonly variant: "tonal-spot";
  readonly contrast: 0;
}

/**
 * A hand-authored palette. \`seed\` is the documented source seed where the
 * theme's own source records one, \`null\` where it does not; no verified
 * recipe exists, so \`variant\` and \`contrast\` are \`null\` rather than a guess.
 */
export interface AuthoredThemeOrigin {
  /** The record discriminant: an authored palette. */
  readonly kind: "authored";
  readonly seed: string | null;
  readonly variant: null;
  readonly contrast: null;
}

/** How one built-in theme's standard palette came to be. */
export type ThemeOrigin = GeneratedThemeOrigin | BaselineThemeOrigin | AuthoredThemeOrigin;

/** Every theme name that ships a built-in stylesheet. */
export type BuiltInThemeName =
${nameUnion};

/**
 * Every built-in theme's origin, keyed by theme name. The map and each record
 * are frozen; the pure annotations let a consumer bundler remove the whole
 * block when it is unused. Iteration order is not a sorting promise.
 */
export const THEME_ORIGINS = /*#__PURE__*/ Object.freeze({
  "${baseline}": /*#__PURE__*/ Object.freeze({ kind: "baseline", seed: BASELINE_SEED, variant: "tonal-spot", contrast: 0 }),
${THEMES.map(generatedRow).join("\n")}
${authored.map(authoredRow).join("\n")}
} as const satisfies Readonly<Record<BuiltInThemeName, ThemeOrigin>>);
${ORIGIN_END}`;
};

/** `src/core/theme/index.ts` with its origin-metadata region current; the hand-written head is kept as it is. */
export const renderCoreThemeIndex = (source = readFileSync("src/core/theme/index.ts", "utf8")): string => {
  const stripped = source.includes(ORIGIN_START)
    ? source.slice(0, source.indexOf(ORIGIN_START)) + source.slice(source.indexOf(ORIGIN_END) + ORIGIN_END.length)
    : source;
  return `${stripped.replace(/\s+$/, "")}\n\n${renderThemeOrigins()}\n`;
};

if (import.meta.main) {
  const originsOnly = process.argv.includes("--origins");
  if (!originsOnly) {
    for (const [path, content] of Object.entries(renderThemes())) {
      await Bun.write(path, content);
      console.log(`wrote ${path}`);
    }
  }
  const expected = renderCoreThemeIndex();
  if (process.argv.includes("--check")) {
    if (readFileSync("src/core/theme/index.ts", "utf8") !== expected) {
      console.error("src/core/theme/index.ts differs from the generated origin metadata; run: bun run themes:origins");
      process.exit(1);
    }
    console.log("src/core/theme/index.ts origin metadata is current");
  } else {
    await Bun.write("src/core/theme/index.ts", expected);
    console.log("wrote src/core/theme/index.ts (origin metadata)");
  }
}
