import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import postcss, { list } from "postcss";
import { compileString } from "sass";
import { sassOptions } from "../build-styles";
import { colourProbeTheme } from "./colour-probe-theme";
import { sha256, sourceHash } from "./matrix-hash";
import { typographyRoles } from "./matrix-metrics";
import {
  ELEVATION_PROBE_SHADOW, SHAPE_PROBE_PX, STATE_PROBE_OPACITY,
  shapeProbeMarkers, stateProbeMarkers, typescaleProbeValue,
} from "./probe-theme-manifest";

const typeMetrics = ["font-size", "line-height", "letter-spacing", "font-weight"] as const;
type TypeMetric = typeof typeMetrics[number];
type RuntimeTypography = Record<string, Record<TypeMetric, string>>;

export type RuntimeProbe = {
  css: string;
  variables: Record<string, string>;
  typography: RuntimeTypography;
  typographyCollisions: string[][];
  stateDeclarations: { opacity: number; alpha: number };
};

const typeProperty = (role: string, metric: string) => `--mtrl-sys-typescale-${role}-${metric}`;
const stateProperty = (key: string) => `--mtrl-sys-state-${key}`;
const metricKey = /^--mtrl-sys-typescale-([a-z-]+)-(font-size|line-height|letter-spacing|font-weight)$/;
const probeConfig = '@use "abstract/emit" as probe-emit with ($typescale-tokens: true, $direction-arms: true);';

function stylesheet(prelude = "") {
  return compileString(`${probeConfig}\n${prelude}\n@use "main";`, sassOptions()).css;
}

function readStock(css: string) {
  const values = new Map<string, string>();
  postcss.parse(css).walkDecls(declaration => {
    const { prop } = declaration;
    if (!metricKey.test(prop) && !prop.startsWith("--mtrl-sys-state-")) return;
    const value = declaration.value.trim();
    const previous = values.get(prop);
    if (previous !== undefined && previous !== value) throw new Error(`Inconsistent stock probe token: ${prop}`);
    values.set(prop, value);
  });
  return values;
}

function nudgeTypography(values: ReadonlyMap<string, string>): RuntimeTypography {
  return Object.fromEntries(typographyRoles.map(role => [role, Object.fromEntries(typeMetrics.map(metric => {
    const property = typeProperty(role, metric);
    const stock = values.get(property);
    if (stock === undefined) throw new Error(`Missing stock typography token: ${property}`);
    return [metric, typescaleProbeValue(stock, metric)];
  })) as Record<TypeMetric, string>]));
}

const numeric = (value: string) => /^\d*\.\d+$/.test(value) ? String(Number(value)) : undefined;

// Sass arithmetic needs numeric state values. Trace each lookup with a
// distinct number, then expose only the paint declarations as runtime vars.
// The shipping stylesheet and Sass maps never receive these trace numbers.
const traceValues = Object.fromEntries(Object.entries(STATE_PROBE_OPACITY).map(([key, value], index) =>
  [key, `${value}${index + 1}97`],
));
const traceOpacity = new Map(Object.entries(traceValues).map(([key, value]) => [String(Number(value)), key]));
const traceAlpha = new Map(Object.entries(traceValues).map(([key, value]) => [String(Number((Number(value) * 100).toFixed(4))), key]));

function rewriteState(css: string, stock: ReadonlyMap<string, string>) {
  const root = postcss.parse(css);
  const stateDeclarations = { opacity: 0, alpha: 0 };
  const expression = (key: string) => {
    const property = stateProperty(key);
    const value = stock.get(property);
    if (!value) throw new Error(`Missing stock state token: ${property}`);
    return `var(${property}, ${value})`;
  };
  root.walkDecls(declaration => {
    const { prop } = declaration;
    const value = declaration.value.trim();
    if (prop.startsWith("--mtrl-sys-state-") && stock.has(prop)) {
      declaration.value = stock.get(prop)!;
      return;
    }
    const opacity = (prop === "opacity" || prop.startsWith("--")) && traceOpacity.get(numeric(value) ?? "");
    if (opacity) {
      declaration.value = expression(opacity);
      stateDeclarations.opacity++;
      return;
    }
    const mix = /^color-mix\((.*)\)$/s.exec(value);
    if (!mix) return;
    const [space, paint, clear, ...extra] = list.comma(mix[1]!);
    if (space !== "in srgb" || !paint || clear !== "transparent" || extra.length) return;
    const [hue, percent, ...tail] = list.space(paint);
    if (!hue || !percent?.endsWith("%") || tail.length) return;
    const alpha = traceAlpha.get(String(Number(percent.slice(0, -1))));
    if (!alpha) return;
    declaration.value = `color-mix(in srgb, ${hue} calc(${expression(alpha)} * 100%), transparent)`;
    stateDeclarations.alpha++;
  });
  return { css: root.toString(), stateDeclarations };
}

export function compileRuntimeProbe(): RuntimeProbe {
  const normal = stylesheet();
  const stock = readStock(normal);
  const typography = nudgeTypography(stock);
  const rolesByTuple = new Map<string, string[]>();
  for (const [role, metrics] of Object.entries(typography)) {
    const tuple = JSON.stringify(typeMetrics.map(metric => metrics[metric]));
    const roles = rolesByTuple.get(tuple) ?? [];
    roles.push(role);
    rolesByTuple.set(tuple, roles);
  }
  const typographyCollisions = [...rolesByTuple.values()].filter(roles => roles.length > 1);
  const variables = Object.fromEntries([
    ...Object.entries(colourProbeTheme.hexByRole).map(([role, hex]) => [`--mtrl-sys-color-${role}`, hex]),
    ...[...shapeProbeMarkers(), ...stateProbeMarkers()].map(({ property, value }) => [property, value]),
    ...Object.entries(typography).flatMap(([role, values]) =>
      Object.entries(values).map(([metric, value]) => [typeProperty(role, metric), value])),
  ]);
  if ([...traceOpacity.keys(), ...[...traceAlpha.keys()].map(value => value + "%")].some(value => normal.includes(value))) {
    throw new Error("Runtime probe state trace value collides with stock CSS");
  }
  const stateMap = Object.entries(traceValues).map(([key, value]) => `"${key}": ${value}`).join(", ");
  const traced = stylesheet(`@use "abstract/variables" as probe-vars with ($state: (${stateMap}));`);
  const result = rewriteState(traced, stock);
  if (!result.stateDeclarations.opacity || !result.stateDeclarations.alpha) throw new Error("Runtime probe state tracing did not reach both paint paths");
  const traceLiterals = [...traceOpacity.keys(), ...[...traceAlpha.keys()].map(value => value + "%")];
  if (traceLiterals.some(value => result.css.includes(value))) {
    const remaining = new Set<string>();
    postcss.parse(result.css).walkDecls(declaration => {
      if (traceLiterals.some(value => declaration.value.includes(value))) {
        remaining.add(`${declaration.prop}: ${declaration.value}`);
      }
    });
    throw new Error(`Unresolved runtime state trace: ${[...remaining].slice(0, 5).join("; ")}`);
  }
  const customProperties = Object.entries(variables).map(([property, value]) => `${property}:${value}!important;`).join("");
  return { ...result, css: `${result.css}\n:root{${customProperties}}\n`, variables, typography, typographyCollisions };
}

if (import.meta.main) {
  const [out, ...rest] = process.argv.slice(2);
  if (!out || rest.length) throw new Error("Usage: bun run scripts/conformance/probe-runtime-theme.ts <output-directory>");
  const destination = resolve(out);
  const { css, variables, typography, typographyCollisions, stateDeclarations } = compileRuntimeProbe();
  const source = await sourceHash(process.cwd());
  const manifest = {
    schema: 1,
    sourceHash: source,
    css: { file: "styles.css", sha256: sha256(css) },
    colour: colourProbeTheme.hexByRole,
    shape: SHAPE_PROBE_PX,
    state: STATE_PROBE_OPACITY,
    typography,
    typographyCollisions,
    elevation: ELEVATION_PROBE_SHADOW,
    variables,
    stateDeclarations,
  };
  await mkdir(destination, { recursive: true });
  await Promise.all([
    Bun.write(join(destination, "styles.css"), css),
    Bun.write(join(destination, "source-hash"), source + "\n"),
    Bun.write(join(destination, "probe-runtime.json"), JSON.stringify(manifest, null, 2) + "\n"),
  ]);
  console.log(`Probe CSS: ${Object.keys(variables).length} variables, ${stateDeclarations.opacity} opacity and ${stateDeclarations.alpha} alpha declarations`);
}
