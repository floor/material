import { dirname, join, resolve } from "node:path";
import { closeSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import type referencePin from "../../conformance/reference.json";
import { concurrencyLine, resolveFixtureConcurrency } from "./concurrency";
import { readAllDriftConfirmations } from "./drift-confirmations";
import { canonicalJson, matrixMeasurementHash, sourceHash } from "./matrix-hash";
import { matrixInputs } from "./matrix-inputs";
import {
  componentPath, componentRecord, hasSplitMatrix, isIsoDate, legacyMatrixPath, materialMeasurementsChanged,
  matrixIndexPath, matrixJson, readMatrixIndex, resolveRecordMeasuredDate,
  sameMatrixIndexContent, writeMatrixFile, type ComponentRecord, type MatrixHeader,
} from "./matrix-store";
import { bindings, matrixRowId } from "./matrix-bindings";
import { colourThemes, parseColour, readBlendedColourRoles, readColourRoles, solveBlendedOpacity, type ResolvedColours, type ThemePalettes } from "./matrix-colours";
import { elevationRole, measureMetric, metricProbe, shadowColour, typographyRoleValue, typographyScalar } from "./matrix-metrics";
import { matrixTokens } from "./matrix-reference";
import { readAllOverrides } from "./overrides";
import type { StockParts } from "./real-theme-parts";
import type { CaseResult, Engine, PartResult } from "./measure";
import type { ComposeReference, FixtureBinding, Override, Probe, ReferenceDetails, RowBinding, SpecReference, Status } from "./matrix-types";

const root = resolve(import.meta.dir, "../..");
export const engines = ["chromium", "webkit"] as const;

/** Run `run` over `items` with at most `limit` workers. Results stay in input order. */
export async function mapInOrder<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  if (items.length === 0) return results;
  let cursor = 0;
  const width = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: width }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await run(items[index]!, index);
    }
  }));
  return results;
}
type MaterialValue = {
  value: string;
  engines: Partial<Record<Engine, string>> | null;
  resolved?: ReferenceDetails;
  resolvedEngines?: Partial<Record<Engine, ResolvedColours>>;
};
export type FixtureReadings = { engine: Engine; measurements: Map<string, CaseResult> }[];
type MatrixOptions = {
  engines?: Engine[];
  out?: string;
  components?: string[];
  rowIds?: ReadonlySet<string>;
  /** Fixture scripts measured at once; the run's flag or env value when omitted. */
  concurrency?: number;
  readComponent?: (binding: FixtureBinding, entry: string, engines: readonly Engine[]) => Promise<FixtureReadings>;
};
const composeRelease = "https://developer.android.com/jetpack/androidx/releases/compose-material3#1.5.0";
const kotlin = "compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3";

const urlId = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;
const hex = /#[A-F\d]{6}\b/i;
const colorMatch = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/;
const asHex = (r: string, g: string, b: string) =>
  "#" + [r, g, b].map(value => Number(value).toString(16).padStart(2, "0")).join("").toUpperCase();

function colorValue(value: string): string | undefined {
  const rgb = colorMatch.exec(value);
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(value);
  if (!rgb && !srgb) return /^(?:\w+ )?(#[A-F\d]{6})$/i.exec(value)?.[1]?.toUpperCase();
  const color = rgb ?? srgb!;
  const alpha = Number(color[4] ?? 1);
  if (alpha === 0) return "transparent";
  const channel = (index: number) => rgb ? color[index]! : String(Math.round(Number(color[index]) * 255));
  const packed = asHex(channel(1), channel(2), channel(3));
  return alpha === 1 ? packed : `${packed} at ${alpha} opacity`;
}

function cssValue(value: string): string {
  return value
    .replace(/(-?[\d.]+) (px|dp|sp|ms)\b/g, "$1$2")
    .replace(/^(-?[\d.]+)px$/, (_, magnitude: string) => `${Math.round(Number(magnitude) * 100) / 100}px`);
}

export function comparable(value: string): string {
  const color = colorValue(value);
  if (color) return color;
  const length = /^(-?[\d.]+)\s*(?:px|dp|sp)(?: all corners| corner size)?$/.exec(value);
  if (length) return `length:${Number(length[1])}`;
  const time = /^(-?[\d.]+)\s*(ms|s)$/.exec(value);
  if (time) return `time:${Number(time[1]) * (time[2] === "s" ? 1000 : 1)}`;
  const percent = /^(-?[\d.]+)\s*%$/.exec(value);
  if (percent) return `percent:${Number(percent[1])}`;
  if (/^-?[\d.]+$/.test(value)) return Number(value).toString();
  return value.toLowerCase().replace(/(-?[\d.]+)\s*(?:dp|sp)\b/g, "$1px");
}

/** Normalises a Compose `*Percent` float (percentage points) to a percent string. */
export function composeComparisonValue(reference: Pick<ComposeReference, "value" | "symbol">): string | null {
  if (reference.value === null) return null;
  if (reference.symbol?.endsWith("Percent") && /^-?\d+(?:\.\d+)?$/.test(reference.value)) {
    return `${Number(reference.value)}%`;
  }
  return reference.value;
}

/** Parse a bound citation like "4dp minimum", "4dp (minimum)", or "32dp (maximum)". */
export function parseBoundLimit(reference: string): { limit: number; kind: "minimum" | "maximum" } | undefined {
  const match = /^([\d.]+)dp (?:\((minimum|maximum)\)|(minimum|maximum))$/.exec(reference);
  if (!match) return undefined;
  return { limit: Number(match[1]), kind: (match[2] ?? match[3]) as "minimum" | "maximum" };
}

/** Test a measured pixel string against a bound citation; returns undefined when reference is not a bound. */
export function meetsBoundLimit(reference: string, value: string): boolean | undefined {
  const bound = parseBoundLimit(reference);
  if (!bound || !value.endsWith("px")) return undefined;
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return undefined;
  return bound.kind === "minimum" ? amount >= bound.limit : amount <= bound.limit;
}

function getPart(row: CaseResult, name: string, id: string): PartResult {
  const part = row.parts[name];
  if (!part) throw new Error(`${id}: missing part ${name} in ${row.id}`);
  return part;
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

/** Extract the uniform CSS colour from a solid `linear-gradient(...)` layer (`"none"` -> transparent). */
export function solidGradientColour(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "none") return "rgba(0, 0, 0, 0)";
  const match = /^linear-gradient\(([\s\S]+)\)$/i.exec(trimmed);
  if (!match) return null;
  const args = splitTopLevel(match[1]!);
  const first = args[0] ?? "";
  const stops = (/^to\s+/i.test(first) || /^-?[\d.]+(?:deg|rad|grad|turn)$/i.test(first)) ? args.slice(1) : args;
  if (stops.length < 2) return null;
  const colours = stops.map(stop => {
    const colourMatch = /^(?:rgba?\([^)]*\)|color\([^)]*\)|#[\da-f]{6})/i.exec(stop.trim());
    if (!colourMatch) return null;
    try {
      return { raw: colourMatch[0], parsed: parseColour(colourMatch[0]) };
    } catch {
      return null;
    }
  });
  if (colours.some(item => item === null)) return null;
  const base = colours[0]!;
  if (colours.some(item => item!.parsed.hex !== base.parsed.hex || Math.abs(item!.parsed.opacity - base.parsed.opacity) > 1e-6)) {
    return null;
  }
  return base.raw;
}

/** Porter-Duff source-over composite of a solid state-layer colour over a container background. */
export function compositeOver(layer: string, container: string): { hex: string; opacity: number } {
  const src = parseColour(layer);
  const dst = parseColour(container);
  const outAlpha = src.opacity + dst.opacity * (1 - src.opacity);
  if (outAlpha === 0) return { hex: "#000000", opacity: 0 };
  const channel = (hex: string, offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16);
  const blend = (offset: number) => {
    const s = channel(src.hex, offset);
    const d = channel(dst.hex, offset);
    const value = (s * src.opacity + d * dst.opacity * (1 - src.opacity)) / outAlpha;
    return Math.round(value).toString(16).padStart(2, "0").toUpperCase();
  };
  return { hex: `#${blend(1)}${blend(3)}${blend(5)}`, opacity: Math.round(outAlpha * 100) / 100 };
}

const colourProbe = (row: RowBinding) =>
  (row.aspect === "colour" || (row.m3Token && row.aspect === "focus")) &&
    "style" in row.probe && (row.probe.shadowColour || row.probe.gradientLayer || /(?:^(?:color|fill|stroke|webkitTextFillColor)$|Color$)/.test(row.probe.style))
    ? row.probe : undefined;

const outlineColourProbe = (row: RowBinding) =>
  row.aspect === "focus" && "outline" in row.probe ? { part: row.probe.part, style: "outlineColor" } : undefined;

function resolveColourReference<T extends SpecReference | ComposeReference>(reference: T, palettes: ThemePalettes): T {
  const { value } = reference;
  if (value === null || value === "transparent") return reference;
  if (!Object.hasOwn(palettes.light, value)) throw new Error(`Unknown colour role ${value}`);
  return {
    ...reference,
    resolved: { light: palettes.light[value]!, dark: palettes.dark[value]!, seed: palettes.seed[value]! },
  };
}

export function compareColour(
  probe: { part: string; style: string; backgroundUnder?: string; shadowColour?: true; blendedOver?: { restCase: string; opacity: number }; gradientLayer?: true },
  rows: { engine: Engine; measurements?: ReadonlyMap<string, CaseResult>; result: CaseResult }[],
  id: string,
) {
  const palettes = rows[0]!.result.themes?.palettes;
  if (!palettes || rows.slice(1).some(({ result }) => JSON.stringify(palettes) !== JSON.stringify(result.themes?.palettes))) {
    throw new Error(`${id}: three-theme palettes are missing or differ between engines`);
  }
  const readings = rows.map(({ result: row }) => {
    const read = (theme: typeof colourThemes[number]) => {
      const style = row.themes?.[theme][probe.part]?.style;
      if (probe.style === "outlineColor" && style?.outlineStyle === "none") return "rgba(0, 0, 0, 0)";
      const value = style?.[probe.style];
      if (!value) throw new Error(`${id}: missing ${probe.style} measurement in ${theme}`);
      if (probe.shadowColour) return shadowColour(value);
      if (probe.gradientLayer) return solidGradientColour(value);
      if (probe.backgroundUnder && parseColour(value).opacity === 0) {
        const underlying = row.themes?.[theme][probe.backgroundUnder]?.style.backgroundColor;
        if (!underlying) throw new Error(`${id}: missing underlying background in ${theme}`);
        return underlying;
      }
      return value;
    };
    const light = read("light");
    const dark = read("dark");
    const seed = read("seed");
    return light && dark && seed ? { light, dark, seed } : null;
  });
  const painted = readings.filter(reading => reading !== null);
  if (painted.length !== readings.length) {
    return {
      material: { value: probe.gradientLayer ? "No measurable gradient layer colour" : "No measurable shadow colour", engines: null },
      palettes,
      status: (): Status => "no-value",
      note: probe.gradientLayer
        ? "The background-image is not a uniform solid linear-gradient layer."
        : "The outer shadow is absent or does not carry one colour across its layers.",
    };
  }
  const { role, transparent, resolved } = probe.blendedOver
    ? readBlendedColourRoles(
      painted,
      rows.map(({ measurements }) => {
        const restRow = measurements?.get(probe.blendedOver!.restCase);
        if (!restRow) throw new Error(`${id}: missing rest case ${probe.blendedOver!.restCase}`);
        const readRest = (theme: typeof colourThemes[number]) => {
          const v = restRow.themes?.[theme][probe.part]?.style[probe.style];
          if (!v) throw new Error(`${id}: missing rest ${probe.style} in ${theme}`);
          return v;
        };
        return { light: readRest("light"), dark: readRest("dark"), seed: readRest("seed") };
      }),
      probe.blendedOver.opacity,
      palettes,
    )
    : readColourRoles(painted, palettes);
  const primary = resolved[0]!;
  const comparison = role ?? (transparent ? "transparent" : null);
  const material: MaterialValue = {
    value: comparison ?? primary.light,
    engines: resolved.every(reading => reading.light === primary.light)
      ? null : Object.fromEntries(rows.map(({ engine }, index) => [engine, resolved[index]!.light])),
    resolved: primary,
    ...(resolved.some(reading => colourThemes.some(theme => primary[theme] !== reading[theme])) ? {
      resolvedEngines: Object.fromEntries(rows.map(({ engine }, index) => [engine, resolved[index]!])),
    } : {}),
  };
  const status = (reference: string | null): Status => {
    if (reference === null) return "no-value";
    if (comparison === reference || (probe.shadowColour && painted.every(reading =>
      colourThemes.every(theme => reading[theme] === palettes[theme][reference])))) return "match";
    return "drift";
  };
  const note = role === null && !transparent ? "The measured colour does not resolve to a unique theme role across all three themes." : "";
  return { material, palettes, status, note };
}

function visibleRect(part: PartResult): PartResult["rect"] {
  const clip = /^inset\(0px ([\d.]+)px(?: round .*)?\)$/.exec(part.style.clipPath ?? "");
  if (!clip) return part.rect;
  const inset = Number(clip[1]);
  return { ...part.rect, x: part.rect.x + inset, width: part.rect.width - 2 * inset };
}

const decimal = (value: number) => Math.round(value * 100) / 100;

export function readProbe(cases: ReadonlyMap<string, CaseResult>, row: CaseResult, probe: Probe, id: string, roleFor: (value: string) => string): string {
  if ("read" in probe && probe.read === "present") {
    if (!Object.hasOwn(row.parts, probe.part)) throw new Error(`${id}: missing presence probe ${probe.part}`);
    return row.parts[probe.part] ? "Present" : "Absent";
  }
  const part = getPart(row, probe.part, id);
  const { style } = part;
  const rect = visibleRect(part);
  const px = (value: number) => `${decimal(value)}px`;
  if ("contentInset" in probe) {
    const reference = getPart(row, probe.relativeTo, id).rect;
    const side = probe.contentInset;
    const suffix = side[0]!.toUpperCase() + side.slice(1);
    const padding = Number.parseFloat(style[`padding${suffix}`] ?? "");
    const border = Number.parseFloat(style[`border${suffix}Width`] ?? "");
    const distances = {
      left: rect.x - (reference.x + reference.width),
      right: reference.x - (rect.x + rect.width),
      bottom: reference.y + reference.height - (rect.y + rect.height),
    };
    if (!Number.isFinite(padding + border)) throw new Error(`${id}: missing content inset geometry`);
    return px(distances[side] + padding + border);
  }
  if ("read" in probe) {
    if (probe.read === "opacity") {
      const raw = style[probe.paint ?? "backgroundColor"];
      const ancestor = probe.opacityAncestor ? getPart(row, probe.opacityAncestor, id).style.opacity : "1";
      if (!raw || !style.opacity || !ancestor) throw new Error(`${id}: missing paint colour or opacity`);
      const color = probe.paint === "backgroundImage" ? solidGradientColour(raw) : raw;
      if (color === null) throw new Error(`${id}: backgroundImage is not a solid linear-gradient layer: ${raw}`);
      if (probe.blendedOver) {
        const restRow = cases.get(probe.blendedOver.restCase);
        if (!restRow) throw new Error(`${id}: missing rest case ${probe.blendedOver.restCase}`);
        const restColor = getPart(restRow, probe.part, id).style[probe.paint ?? "backgroundColor"];
        const palettes = row.themes?.palettes ?? restRow.themes?.palettes ?? [...cases.values()].find(c => c.themes?.palettes)?.themes?.palettes;
        const layerHex = palettes?.light[probe.blendedOver.layerRole];
        if (!restColor || !layerHex) throw new Error(`${id}: missing blended opacity inputs`);
        return String(solveBlendedOpacity(color, restColor, layerHex));
      }
      return String(decimal(parseColour(color).opacity * Number(style.opacity) * Number(ancestor)));
    }
    if (probe.read === "translateX") {
      const matrix = /^matrix\(([^)]+)\)$/.exec(style.transform ?? "");
      const translated = matrix ? Number(matrix[1]!.split(",")[4]) : 0;
      return px(translated + (parseFloat(style.translate ?? "") || 0));
    }
    if (!style.boxShadow) throw new Error(`${id}: missing box shadow`);
    if (style.boxShadow === "none") return "Level 0";
    const shadow = style.boxShadow.replace(/rgba?\([^)]*\)\s*/g, "");
    if (shadow === "0px 1px 2px 0px, 0px 1px 3px 1px") return "Level 1";
    if (shadow === "0px 1px 3px 0px, 0px 4px 8px 3px") return "Level 3";
    return cssValue(style.boxShadow);
  }
  if ("transitionDuration" in probe) {
    const properties = style.transitionProperty?.split(",").map(property => property.trim());
    const durations = style.transitionDuration?.split(",");
    const index = properties?.lastIndexOf(probe.transitionDuration) ?? -1;
    const value = index < 0 || !durations?.length ? undefined : durations[index % durations.length]?.trim();
    if (!value || !/^[\d.]+m?s$/.test(value)) throw new Error(`${id}: missing ${probe.transitionDuration} transition duration`);
    return `${decimal(parseFloat(value) * (value.endsWith("ms") ? 1 : 1000))}ms`;
  }
  if ("gap" in probe) {
    const other = visibleRect(getPart(row, probe.relativeTo, id));
    if (probe.gap === "vertical") return px(Math.max(other.y - rect.y - rect.height, rect.y - other.y - other.height, 0));
    return px(probe.gap === "right" ? other.x - rect.x - rect.width : other.y - rect.y - rect.height);
  }
  if ("styles" in probe) {
    const values = probe.styles.map(property => {
      const value = style[property];
      if (value === undefined) throw new Error(`${id}: missing computed property ${property}`);
      return cssValue(value);
    });
    return values[0] === values[1] ? values[0]! : values.join(" / ");
  }
  if ("sideInsets" in probe) {
    const other = getPart(row, probe.sideInsets, id).rect;
    return `${px(rect.x - other.x)} / ${px(other.x + other.width - rect.x - rect.width)}`;
  }
  if ("different" in probe) {
    const other = visibleRect(getPart(row, probe.relativeTo, id));
    const size = (box: typeof rect) => probe.different === "aspectRatio" ? box.width / box.height : box[probe.different];
    return Math.abs(size(rect) - size(other)) > 0.01 ? "Present" : "Absent";
  }
  if ("widthPair" in probe || "heightPair" in probe) {
    const axis = "widthPair" in probe ? "width" : "height";
    const secondCase = "widthPair" in probe ? probe.widthPair : probe.heightPair;
    const other = cases.get(secondCase);
    if (!other) throw new Error(`${id}: missing ${axis} comparison ${secondCase}`);
    return `${px(rect[axis])} / ${px(getPart(other, probe.part, id).rect[axis])}`;
  }
  if ("ratio" in probe) {
    const base = getPart(row, probe.relativeTo, id).rect[probe.ratio];
    if (!(base > 0)) throw new Error(`${id}: ${probe.relativeTo} has no ${probe.ratio}`);
    return `${decimal(rect[probe.ratio] / base * 100)}%`;
  }
  if ("box" in probe) return px(rect[probe.box]);
  if ("inset" in probe) {
    const reference = getPart(row, probe.relativeTo, id).rect;
    const distances = {
      left: rect.x - reference.x,
      right: reference.x + reference.width - rect.x - rect.width,
      top: rect.y - reference.y,
      bottom: reference.y + reference.height - rect.y - rect.height,
    };
    return px(distances[probe.inset]);
  }
  if ("outline" in probe) {
    if (!style.outlineStyle || !style.outlineWidth || !style.outlineColor || !style.outlineOffset) {
      throw new Error(`${id}: the fixture did not read the outline`);
    }
    if (style.outlineStyle === "none") return "No outline";
    return `${cssValue(style.outlineWidth)} ${style.outlineStyle} ${roleFor(style.outlineColor)} at ${cssValue(style.outlineOffset)}`;
  }
  if (probe.corners) {
    const values = probe.corners.map(corner => {
      const value = style[corner];
      if (!value) throw new Error(`${id}: missing ${corner} in ${row.id}/${probe.part}`);
      return cssValue(value);
    });
    return values.every(value => value === values[0]) ? values[0]! : values.join(" ");
  }
  const value = style[probe.style];
  if (!value) throw new Error(`${id}: missing ${probe.style} in ${row.id}/${probe.part}`);
  // A zero-length SVG path with a round cap paints a fully rounded dot.
  if (probe.style === "strokeLinecap" && value === "round") return "CornerFull";
  const radiusPercent = probe.resolveRadiusPercent ? /^([\d.]+)%$/.exec(value) : null;
  if (radiusPercent) {
    const fraction = Number(radiusPercent[1]) / 100;
    const horizontal = px(fraction * rect.width);
    const vertical = px(fraction * rect.height);
    return horizontal === vertical ? horizontal : `${horizontal} / ${vertical}`;
  }
  return colorValue(value) ? roleFor(value) : cssValue(value);
}

export async function readFixture(entry: string, ids: string[], engine: Engine, themeCases: string[] = [], metricCases: string[] = [], stockParts: StockParts = {}): Promise<Map<string, CaseResult>> {
  const command = [process.execPath, join(import.meta.dir, `${entry}.ts`), `--cases=${JSON.stringify(ids)}`];
  if (ids.length === 1 && ids[0] === "behavior") command.push("--matrix-behavior");
  if (engine === "webkit") command.push("--webkit");
  if (engine === "firefox") command.push("--firefox");
  if (themeCases.length) command.push(`--theme-cases=${JSON.stringify(themeCases)}`);
  if (metricCases.length) command.push(`--metric-cases=${JSON.stringify(metricCases)}`);
  const temporary = mkdtempSync(join(tmpdir(), "material-conformance-"));
  const output = join(temporary, "fixture.json");
  const partsFile = Object.keys(stockParts).length ? join(temporary, "stock-parts.json") : undefined;
  let result: { source: string; engine: string; rows: CaseResult[] };
  try {
    if (partsFile) await Bun.write(partsFile, JSON.stringify(stockParts));
    const fd = openSync(output, "w");
    let child: ReturnType<typeof Bun.spawn>;
    try {
      child = Bun.spawn(command, {
        cwd: root, stdout: fd, stderr: "inherit",
        env: { ...process.env, MATERIAL_CONFORMANCE_STOCK_PARTS: partsFile ?? "" },
      });
    } finally {
      closeSync(fd);
    }
    const exitCode = await child.exited;
    if (exitCode) throw new Error(`${entry} (${engine}) exited ${exitCode}`);
    try {
      result = await Bun.file(output).json();
    } catch (cause) {
      const saved = join(root, "analysis", `conformance-${entry}-${engine}.log`);
      await Bun.write(saved, Bun.file(output));
      throw new Error(`${entry} (${engine}) produced invalid JSON; see ${saved}`, { cause });
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  if (result.source !== "dist" || result.engine !== engine) {
    throw new Error(`${entry}: expected ${engine} against dist, got ${result.engine} against ${result.source}`);
  }
  const rows = new Map(result.rows.map(row => [row.id, row]));
  if (rows.size !== ids.length || ids.some(id => !rows.has(id))) {
    throw new Error(`${entry}: fixture did not return the requested cases`);
  }
  return rows;
}

async function measuredBuildHash(): Promise<string> {
  if (!await Bun.file(join(root, "dist", "index.js")).exists()) {
    throw new Error("Build the package with bun run build before generating the conformance matrix");
  }
  const stamp = await Bun.file(join(root, "dist", "source-hash")).text().catch(() => "");
  const hash = stamp.trim();
  if (!hash) throw new Error("dist/source-hash is missing or empty. Run bun run build before generating the conformance matrix.");
  if (hash !== await sourceHash(root)) {
    throw new Error("dist/source-hash differs from src/ content. Run bun run build before generating the conformance matrix.");
  }
  return hash;
}

export async function generateMatrix(entries: ReadonlyMap<string, string>, check: boolean, options: MatrixOptions = {}): Promise<void> {
  const started = performance.now();
  if (options.readComponent && options.out === undefined) {
    throw new Error("Custom matrix readings require a separate output file");
  }
  const concurrency = options.concurrency ?? resolveFixtureConcurrency();
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error(`The matrix needs a positive fixture-script count, got ${concurrency}`);
  }
  // Diagnostics go to stderr: some entries write their JSON result to stdout.
  console.error(concurrencyLine(concurrency));
  const activeEngines = options.engines ?? engines;
  if (!activeEngines.length || new Set(activeEngines).size !== activeEngines.length) {
    throw new Error("The matrix needs at least one engine with no duplicates");
  }
  const requested = options.components;
  const componentBindings = requested === undefined ? bindings : bindings.filter(binding => requested.includes(binding.id));
  if (options.rowIds && options.out === undefined) throw new Error("Row selection requires a separate output file");
  const selected = options.rowIds ? componentBindings.map(binding => ({
    ...binding, rows: binding.rows.filter(row => options.rowIds!.has(matrixRowId(binding.id, row.key))),
  })).filter(binding => binding.rows.length) : componentBindings;
  if (options.rowIds && selected.reduce((count, binding) => count + binding.rows.length, 0) !== options.rowIds.size) {
    throw new Error("Unknown matrix row in the selection");
  }
  if (requested && (!selected.length || selected.length !== requested.length)) {
    throw new Error("Specify distinct matrix component IDs from the index");
  }
  const hasRecords = hasSplitMatrix(root);
  const split = options.out === undefined && hasRecords;
  if (requested && !hasRecords) throw new Error("Component-scoped measurement requires a split matrix");
  const inputHashes = split ? await matrixInputs(root, { bindings, matrixRowId }) : undefined;
  const builtSourceHash = await measuredBuildHash();
  const referencePath = "conformance/reference.json";
  const referenceFile = Bun.file(join(root, referencePath));
  const referenceText = await referenceFile.text();
  const pin = JSON.parse(referenceText) as typeof referencePin;
  const overrides: Record<string, Override> = await readAllOverrides(root);
  // A generated difference is a candidate until a hand check confirms it real;
  // per-component confirmed ids live under conformance/drift-confirmations/<id>.json
  // so parallel PRs do not collide and the mark survives a rebind.
  const confirmedDrifts = await readAllDriftConfirmations(root);
  const specValues: Record<string, SpecReference> = await Bun.file(join(root, "conformance", "spec-values.json")).json();
  const allIds = new Set<string>();
  const fixtures = new Set<string>();
  for (const binding of bindings) {
    if (!entries.has(binding.fixture) || fixtures.has(binding.fixture)) {
      throw new Error(`Unknown or repeated conformance fixture ${binding.fixture}`);
    }
    fixtures.add(binding.fixture);
    for (const row of binding.rows) {
      const id = matrixRowId(binding.id, row.key);
      if (!urlId.test(id) || allIds.has(id)) throw new Error(`Invalid or repeated row id ${id}`);
      allIds.add(id);
    }
  }
  if (fixtures.size !== entries.size) throw new Error("Every conformance fixture must participate in the matrix");
  for (const [id, override] of Object.entries(overrides)) {
    if (!allIds.has(id)) throw new Error(`Unknown override ${id}`);
    if (override.compose && !override.reason?.trim()) throw new Error(`Compose override ${id} needs a reason`);
  }
  for (const [id, spec] of Object.entries(specValues)) {
    if (!allIds.has(id)) throw new Error(`Unknown specification row ${id}`);
    if (overrides[id]?.spec?.value != null) throw new Error(`Specification row ${id} already has a value`);
    if (!spec.value?.trim() || !spec.section.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(spec.read) ||
        !/^https:\/\/m3.material.io\/components\/[a-z-]+\/specs$/.test(spec.url)) {
      throw new Error(`Specification row ${id} needs a value, official specs URL, section and read date`);
    }
  }
  const files = new Set<string>();
  for (const { id, rows } of selected) {
    for (const row of rows) {
      if (!overrides[matrixRowId(id, row.key)]?.compose && row.token) files.add(row.token.split(".")[0]!);
    }
  }
  const tokens = await matrixTokens(root, files);
  const lookup = new Map(tokens.map(row => [`${row.file}.${row.token}`, row]));
  const roles = new Map<string, string>();
  for (const token of tokens.filter(row => row.file === "ColorLightTokens")) {
    const palette = lookup.get(token.raw);
    if (!palette) continue;
    const bytes = /^Color\(red = (\d+), green = (\d+), blue = (\d+)\)$/.exec(palette.raw);
    const color = bytes ? asHex(bytes[1]!, bytes[2]!, bytes[3]!) : /^Color\(0xFF([A-F\d]{6})\)$/i.exec(palette.raw)?.[1];
    if (color) {
      const key = color.startsWith("#") ? color : `#${color.toUpperCase()}`;
      if (!roles.has(key)) roles.set(key, token.token);
    }
  }

  const specDefault: SpecReference = {
    value: null, url: pin.reference.m3Site.url, section: "", read: pin.reference.m3Site.read,
  };
  const composeDefault: ComposeReference = { value: null, file: null, symbol: null, line: null, url: composeRelease };

  function composeFor(id: string, binding: RowBinding): ComposeReference {
    if (overrides[id]?.compose) return overrides[id]!.compose!;
    if (!binding.token) return composeDefault;
    const token = lookup.get(binding.token);
    if (!token) throw new Error(`${id}: no released token ${binding.token}`);
    const role = /^ColorSchemeKeyTokens\.(\w+)$/.exec(token.raw)?.[1];
    const light = hex.exec(token.resolved)?.[0];
    const file = `${token.file}.kt`;
    const line = Number(token.source.split(":")[1]);
    const reference: ComposeReference = {
      value: role && colourProbe(binding) ? role : role && light ? `${role} ${light}` : cssValue(token.resolved),
      file, symbol: token.token, line,
      url: `https://github.com/androidx/androidx/blob/${pin.reference.compose.commit}/${kotlin}/tokens/${file}#L${line}`,
    };
    const shape = /^ShapeKeyTokens\.(Corner\w+)$/.exec(token.raw)?.[1] ??
      /^ShapeTokens\.CornerValue(\w+)$/.exec(token.raw)?.[1]?.replace(/^/, "Corner");
    if (shape && binding.aspect === "shape") {
      const top = /^topStart ([\d.]+)dp\b/.exec(reference.value ?? "");
      const size = reference.value === "square (RectangleShape)" ? "0dp" : reference.value!;
      return { ...reference, value: shape, resolved: { radius: top ? `${top[1]}dp` : size } };
    }
    const typeRole = /^TypographyKeyTokens\.(\w+)$/.exec(token.raw)?.[1] ??
      (token.file === "TypeScaleTokens" ? /^(\w+?)(?:Tracking|LineHeight|Size|Weight)$/.exec(token.token)?.[1] : undefined);
    if (typeRole && binding.aspect === "typography") {
      const property = (suffix: string) => {
        const result = lookup.get(`TypeScaleTokens.${typeRole}${suffix}`);
        if (!result) throw new Error(`${id}: missing typography role property ${suffix}`);
        return cssValue(result.resolved);
      };
      const weights: Record<string, string> = {
        "TypefaceTokens.WeightRegular": "400", "TypefaceTokens.WeightMedium": "500", "TypefaceTokens.WeightBold": "700",
      };
      const weight = weights[property("Weight")];
      if (!weight) throw new Error(`${id}: unknown type-scale weight ${property("Weight")}`);
      return { ...reference, value: typeRole, resolved: { size: property("Size"), weight, lineHeight: property("LineHeight"), tracking: property("Tracking") } };
    }
    const elevation = /^ElevationTokens\.(Level[0-5])$/.exec(token.raw)?.[1];
    if (elevation && binding.aspect === "elevation") {
      return { ...reference, value: elevation, resolved: { elevation: reference.value! } };
    }
    return reference;
  }

  type MatrixRow = {
    id: string; property: string; aspect: RowBinding["aspect"]; variant?: string; state: string;
    m3Token?: string; m3Tokens?: readonly string[]; case?: string; element?: string;
    density: number; spec: SpecReference; compose: ComposeReference;
    material: MaterialValue;
    status: { spec: Status; compose: Status }; note: string; issue: string | null;
    /** A generated difference no hand check has confirmed yet. */
    candidate?: true;
  };
  const components = new Map<string, { id: string; name: string; properties: MatrixRow[] }>();
  const measuredPages = await mapInOrder(selected, concurrency, async binding => {
    const entry = entries.get(binding.fixture)!;
    const cases = [...new Set(binding.rows.flatMap(row => "widthPair" in row.probe
      ? [row.case, row.probe.widthPair]
      : "heightPair" in row.probe ? [row.case, row.probe.heightPair]
      : "blendedOver" in row.probe && row.probe.blendedOver
        ? [row.case, row.probe.blendedOver.restCase]
        : [row.case]))];
    const regular = cases.filter(id => id !== "behavior");
    const metricCases = [...new Set(binding.rows.filter(metricProbe).map(row => row.case))];
    const themeCases = [...new Set([
      ...binding.rows.filter(row => colourProbe(row) || outlineColourProbe(row)).map(row => row.case),
      ...binding.rows.flatMap(row => "blendedOver" in row.probe && row.probe.blendedOver ? [row.probe.blendedOver.restCase] : []),
      ...metricCases,
    ])];
    let readings: FixtureReadings;
    if (options.readComponent) {
      readings = await options.readComponent(binding, entry, activeEngines);
    } else {
      readings = [];
      const boundParts: Record<string, Record<string, NonNullable<RowBinding["boundPart"]>>> = {};
      for (const row of binding.rows) {
        if (row.boundPart) (boundParts[row.case] ??= {})[row.probe.part] = row.boundPart;
      }
      for (const engine of activeEngines) {
        readings.push({ engine, measurements: await readFixture(entry, regular, engine, themeCases, metricCases, boundParts) });
      }
      if (cases.includes("behavior")) {
        for (const { engine, measurements } of readings) {
          const extra = await readFixture(entry, ["behavior"], engine);
          measurements.set("behavior", extra.get("behavior")!);
        }
      }
    }
    if (readings.length !== activeEngines.length || readings.some(({ engine }, index) => engine !== activeEngines[index])) {
      throw new Error(`${entry}: readings do not match the ordered engine roster`);
    }
    const component: { id: string; name: string; properties: MatrixRow[] } = {
      id: binding.id, name: binding.name, properties: [],
    };
    for (const row of binding.rows) {
      const id = matrixRowId(binding.id, row.key);
      const existingSpec = overrides[id]?.spec ?? specDefault;
      const publishedSpec = specValues[id] ?? row.spec;
      const spec = publishedSpec ?? existingSpec;
      const compose = composeFor(id, row);
      const forRole = (value: string) => {
        const normalized = colorValue(value) ?? value;
        const referenceColor = [existingSpec.value, compose.value].find(value =>
          value && /^\w+ (#[A-F\d]{6})$/i.exec(value)?.[1] === normalized);
        if (referenceColor) return referenceColor;
        const role = roles.get(normalized);
        return role ? `${role} ${normalized}` : normalized;
      };
      const rowReadings = readings.map(({ engine, measurements }) => ({ engine, measurements, result: measurements.get(row.case)! }));
      const primary = rowReadings[0]!.result;
      if (rowReadings.some(({ result }) => result.state !== primary.state || result.density !== primary.density)) {
        throw new Error(`${id}: fixture metadata differs by engine`);
      }
      const segments = id.split("/");
      const hasFixtureState = segments.length === 4 && !/^(?:xs|s|m|l|xl)$/.test(segments[3]!);
      const metadata = {
        id, property: row.property, aspect: row.aspect,
        ...(row.m3Token && { m3Token: row.m3Token, case: row.case, element: row.probe.part }),
        ...(row.m3Tokens?.length && { m3Tokens: row.m3Tokens }),
        variant: row.variant ?? (hasFixtureState ? segments[2] : undefined),
        state: hasFixtureState ? segments[3]! : primary.state, density: primary.density,
      };
      const reason = overrides[id]?.reason ?? "";
      const probe = colourProbe(row);
      if (probe) {
        const result = compareColour(probe, rowReadings, id);
        component.properties.push({
          ...metadata, spec: resolveColourReference(spec, result.palettes), compose: resolveColourReference(compose, result.palettes),
          material: result.material, status: { spec: result.status(spec.value), compose: result.status(compose.value) },
          note: [reason, result.note].filter(Boolean).join(" "), issue: null,
        });
        continue;
      }
      const outline = outlineColourProbe(row);
      const measuredOutline = outline && rowReadings.some(({ result }) => getPart(result, outline.part, id).style.outlineStyle !== "none")
        ? compareColour(outline, rowReadings, id) : undefined;
      const outlineRole = (engine: Engine, value: string) => measuredOutline
        ? measuredOutline.material.engines?.[engine] ?? measuredOutline.material.value : forRole(value);
      const values = rowReadings.map(({ engine, measurements, result }) =>
        [engine, readProbe(measurements, result, row.probe, id, value => outlineRole(engine, value))] as const,
      );
      const primaryValue = values[0]![1];
      const engineValues = values.every(([, value]) => value === primaryValue) ? null : Object.fromEntries(values);
      const pairedCase = "widthPair" in row.probe ? row.probe.widthPair
        : "heightPair" in row.probe ? row.probe.heightPair : undefined;
      const status = (reference: string | null, fromPublishedSpecs = false): Status => {
        if (reference === null) return "no-value";
        const comparison = fromPublishedSpecs
          ? reference.replace(/^(\d+(?:\.\d+)?)pt$/, "$1px")
            .replace(/^\w+ (#[A-F\d]{6} at [\d.]+ opacity)$/i, "$1")
          : reference;
        const target = comparable(comparison);
        if (reference === "Full rail width") {
          return rowReadings.every(({ result }) => {
            const item = getPart(result, row.probe.part, id).rect;
            const rail = getPart(result, "container", id).rect;
            return Math.abs(item.x - rail.x) < 0.01 && Math.abs(item.width - rail.width) < 0.01;
          }) ? "match" : "drift";
        }
        const agrees = (value: string) => {
          if ("style" in row.probe && row.probe.style === "fontFamily") {
            const firstFamily = (fonts: string) => fonts.split(",")[0]!.trim().replace(/^["']|["']$/g, "").toLowerCase();
            return firstFamily(value) === firstFamily(comparison);
          }
          // An unset letter-spacing reads "normal", which is zero for tracking
          // comparisons; normalise so a zero-tracked role is not a string drift.
          if (value === "normal" && row.aspect === "typography" && row.probe && "style" in row.probe && row.probe.style === "letterSpacing") {
            return comparable("0px") === target;
          }
          if (reference === "Visible keyboard focus ring") {
            return Number(/^([\d.]+)px (?:solid|double|dotted|dashed) /.exec(value)?.[1] ?? 0) > 0;
          }
          if (reference === "Visible state layer") return Number(value) > 0;
          if (reference === "Raised") return /^Level [1-5]$/.test(value);
          if (fromPublishedSpecs && row.aspect === "elevation" && reference === "0dp") {
            return value === "none" || value === "Level 0";
          }
          const bound = meetsBoundLimit(reference, value);
          if (bound !== undefined) return bound;
          if (row.m3Token && pairedCase && !comparison.includes(" / ")) {
            return value.split(" / ").every(measurement => comparable(measurement) === target);
          }
          return comparable(value) === target;
        };
        return values.every(([, value]) => agrees(value)) ? "match" : "drift";
      };
      const metric = metricProbe(row);
      if (metric) {
        const result = measureMetric(metric, [primary, ...rowReadings.slice(1).map(({ result }) => result)], primaryValue, id);
        // A weight probe compares the property itself, even when several type
        // roles share the same metrics. A font-family row records the measured
        // stack, never the typescale role its metrics happen to resolve to.
        const weightOnly = metric.kind === "typography" && metric.style === "fontWeight";
        const fontFamily = metric.kind === "typography" && metric.style === "fontFamily";
        const scalar = (reference: SpecReference | ComposeReference) =>
          row.m3Token && metric.kind === "typography" && !reference.resolved
            ? typographyScalar(metric.style, reference.value) : undefined;
        const scalarSpec = scalar(spec) !== undefined;
        const bareSpecRole = row.m3Token && metric.kind === "typography" && !spec.resolved &&
          /^(?:Emphasized)?(?:Display|Headline|Title|Body|Label)(?:Large|Medium|Small)(?:Prominent)?$/.test(spec.value ?? "");
        const roleValue = typographyRoleValue(metric.style, result.roleTypography);
        const measuredScalar = typographyScalar(metric.style, roleValue ?? null);
        const metricStatus = (reference: SpecReference | ComposeReference, fromSpec: boolean): Status => {
          const details = reference.resolved;
          if (!details) {
            const expectedScalar = scalar(reference);
            if (expectedScalar !== undefined) {
              // Compare a value to a value: the part's role when it resolves
              // uniquely, otherwise the measured property itself.
              const measuredValue = measuredScalar ?? typographyScalar(metric.style, primaryValue);
              if (measuredValue === undefined) return "no-value";
              return measuredValue === expectedScalar ? "match" : "drift";
            }
            const comparisonValue = !fromSpec && "symbol" in reference
              ? composeComparisonValue(reference) : reference.value;
            if (metric.kind === "shape" && row.m3Token && comparisonValue) {
              if (/^50(?:\.0+)?%$/.test(comparisonValue)) return result.role === "CornerFull" ? "match" : "drift";
            }
            if (fromSpec && row.m3Token && reference.value) {
              const expected = reference.value;
              if (metric.kind === "elevation") {
                const level = elevationRole(expected);
                if (level) return result.role === level ? "match" : "drift";
              }
              if (metric.kind === "shape") {
                if (expected === "CornerNone") return status("0dp", true);
                if (/^Corner(?:Value)?[A-Z]/.test(expected)) {
                  return result.role === expected.replace(/^CornerValue/, "Corner") ? "match" : "drift";
                }
              }
              if (bareSpecRole) {
                if (result.role === null) return metric.requireFont ? "drift" : "no-value";
                return result.role === expected ? "match" : "drift";
              }
            }
            return status(comparisonValue, fromSpec);
          }
          if (weightOnly && "weight" in details) return status(details.weight, fromSpec);
          if ("radius" in details && reference.value === "CornerNone" && result.role === null) {
            return status(details.radius, fromSpec);
          }
          if (result.role !== reference.value) return "drift";
          if ("elevation" in details) return values.every(([, value]) => elevationRole(value) === result.role) ? "match" : "drift";
          if ("radius" in details) {
            if (result.role === "CornerFull" && details.radius === "circle (CornerFull)") return "match";
            return status(details.radius, fromSpec);
          }
          if ("tracking" in details) {
            const value = typographyRoleValue(metric.style, details);
            if (value !== undefined) return status(value, fromSpec);
          }
          throw new Error(`${id}: unsupported resolved reference for ${metric.style}`);
        };
        const manualScalar = (scalarSpec || scalar(compose) !== undefined) && measuredScalar === undefined;
        const manualRole = bareSpecRole && !metric.requireFont && result.role === null;
        const note = manualScalar || manualRole ? "Manual: the measured typography could not be resolved to a unique typescale value."
          : !weightOnly && !fontFamily && result.role === null ? "The measured value could not be assigned a unique role." : "";
        component.properties.push({
          ...metadata, spec, compose,
          material: {
            value: scalarSpec ? roleValue ?? primaryValue : weightOnly || fontFamily ? primaryValue : result.role ?? primaryValue,
            engines: engineValues,
            resolved: result.resolved,
          },
          status: { spec: metricStatus(spec, true), compose: metricStatus(compose, false) },
          note: [reason, note].filter(Boolean).join(" "), issue: null,
        });
        continue;
      }
      component.properties.push({
        ...metadata,
        spec, compose,
        material: {
          value: primaryValue, engines: engineValues,
          ...(measuredOutline && {
            resolved: measuredOutline.material.resolved,
            resolvedEngines: measuredOutline.material.resolvedEngines,
          }),
        },
        status: { spec: status(spec.value, Boolean(publishedSpec)), compose: status(composeComparisonValue(compose)) },
        note: [
          reason, measuredOutline?.note,
          row.m3Token && pairedCase && `Paired readings are ${row.case} / ${pairedCase}.`,
        ].filter(Boolean).join(" "), issue: null,
      });
    }
    return { component, cases: cases.length, fixture: binding.fixture };
  });
  for (const { component, cases, fixture } of measuredPages) {
    const existing = components.get(component.id);
    if (existing) existing.properties.push(...component.properties);
    else components.set(component.id, component);
    console.error(`Measured ${fixture} (${cases} cases per engine)`);
  }
  const sorted = [...components.values()].sort((a, b) => a.id.localeCompare(b.id, "en"));
  const version: { version: string } = await Bun.file(join(root, "package.json")).json();
  const packageFile = createRequire(import.meta.url).resolve("playwright-core/package.json");
  const web: { browsers: { name: string; browserVersion?: string }[] } = await Bun.file(join(dirname(packageFile), "browsers.json")).json();
  const versionOf = (name: Engine) => {
    const found = web.browsers.find(browser => browser.name === name)?.browserVersion;
    if (!found) throw new Error(`Playwright did not declare a version for ${name}`);
    return found;
  };
  if (await measuredBuildHash() !== builtSourceHash) {
    throw new Error("src/ and dist/ changed during measurement. Run bun run build and regenerate the conformance matrix.");
  }
  const measuredComponents = sorted.map(component => {
    const properties = component.properties.sort((a, b) => a.id.localeCompare(b.id, "en"));
    for (const row of properties) {
      if (!row.m3Token || row.status.spec !== "drift") continue;
      if (confirmedDrifts.has(row.id)) {
        const issue = confirmedDrifts.get(row.id);
        if (issue) row.issue = issue;
      } else row.candidate = true;
    }
    return { ...component, properties };
  });
  const runDate = process.env.MATRIX_MEASURED_DATE?.trim() || new Date().toISOString().slice(0, 10);
  if (!isIsoDate(runDate)) {
    throw new Error(`MATRIX_MEASURED_DATE must be a real YYYY-MM-DD calendar date (got ${runDate})`);
  }
  const header: MatrixHeader = {
    schema: 1, material: version.version, commit: pin.materialCommit, measured: pin.measured,
    references: {
      spec: { name: "Material 3 specification", ...pin.reference.m3Site },
      compose: {
        name: "Jetpack Compose Material 3", version: pin.reference.compose.version,
        commit: pin.reference.compose.commit, date: pin.reference.compose.released, url: composeRelease,
      },
    },
    method: {
      browsers: [...activeEngines], engines: Object.fromEntries(activeEngines.map(engine => [engine, versionOf(engine)])),
      note: activeEngines.length === 2
        ? "Both engines measure every value. Separate engine values appear where they differ."
        : "The listed engines measure every value. Separate engine values appear where they differ.",
    },
  };
  if (inputHashes) {
    const after = await matrixInputs(root, { bindings, matrixRowId });
    const previous = await readMatrixIndex(root);
    const proposed = { ...header, components: [...new Set(bindings.map(binding => binding.id))].sort((a, b) => a.localeCompare(b, "en")) };
    if (requested && !sameMatrixIndexContent(previous, proposed)) {
      throw new Error("Matrix index changed. Regenerate the full matrix for a roster or publication change.");
    }
    const existingRecords = await Promise.all(measuredComponents.map(async component => {
      const file = Bun.file(join(root, componentPath(component.id)));
      return await file.json().catch(() => undefined) as ComponentRecord<MatrixRow> | undefined;
    }));
    const measurementsChanged = previous.components.some(id => !proposed.components.includes(id)) ||
      measuredComponents.some((component, position) =>
        materialMeasurementsChanged(existingRecords[position]?.component, component));
    const index = measurementsChanged
      ? { ...proposed, measured: runDate }
      : { ...proposed, commit: previous.commit, measured: previous.measured };
    const indexChanged = canonicalJson(previous) !== canonicalJson(index);
    const differences: string[] = indexChanged ? [matrixIndexPath] : [];
    for (const { id } of measuredComponents) {
      if (inputHashes.get(id) !== after.get(id)) throw new Error(`${id}: measurement inputs changed during measurement`);
    }
    if (await referenceFile.text() !== referenceText) {
      throw new Error("conformance/reference.json changed during measurement");
    }
    for (const [position, component] of measuredComponents.entries()) {
      const inputHash = inputHashes.get(component.id)!;
      const path = componentPath(component.id);
      const measured = resolveRecordMeasuredDate(existingRecords[position], component, runDate);
      const record = componentRecord(component, inputHash, measured);
      if (check) {
        if (await Bun.file(join(root, path)).text().catch(() => undefined) !== matrixJson(record)) {
          differences.push(path);
          await Bun.write(join(root, "analysis", "conformance-matrix-actual", `${component.id}.json`), matrixJson(record));
        }
      } else {
        await writeMatrixFile(root, path, record);
      }
    }
    if (check && differences.includes(matrixIndexPath)) {
      await Bun.write(join(root, "analysis", "conformance-matrix-actual", "index.json"), matrixJson(index));
    }
    if (check && differences.length) throw new Error(`Regenerated matrix records differ: ${differences.join(", ")}`);
    if (!check) {
      if (!requested) {
        for (const id of previous.components) {
          if (!index.components.includes(id)) await rm(join(root, componentPath(id)));
        }
      }
      if (indexChanged) await writeMatrixFile(root, matrixIndexPath, index);
      // A prepared stamp that produced identical readings does not publish a
      // new revision. Keep both copies of the previous stamp in agreement.
      if (pin.materialCommit !== index.commit || pin.measured !== index.measured) {
        await writeMatrixFile(root, referencePath, { ...pin, materialCommit: index.commit, measured: index.measured });
      }
    }
  } else {
    const destination = resolve(root, options.out ?? legacyMatrixPath);
    const { schema, material, commit, measured, references, method } = header;
    const json = matrixJson({
      schema, material, commit, measured, sourceHash: builtSourceHash,
      measurementHash: matrixMeasurementHash(measuredComponents, builtSourceHash), references, method,
      components: measuredComponents,
    });
    if (check && options.out === undefined) {
      if (await Bun.file(destination).text() !== json) {
        const actual = join(root, "analysis", "conformance-matrix-actual.json");
        await Bun.write(actual, json);
        const diff = Bun.spawnSync(["git", "diff", "--no-index", "--", legacyMatrixPath, actual], { cwd: root, stdout: "inherit" });
        throw new Error(`The regenerated conformance matrix differs from the committed copy (diff exit ${diff.exitCode})`);
      }
    } else {
      await mkdir(dirname(destination), { recursive: true });
      await Bun.write(destination, json);
    }
  }
  const rows = selected.reduce((count, binding) => count + binding.rows.length, 0);
  const report = options.readComponent ? console.error : console.log;
  report(`Conformance matrix: ${rows} rows across ${sorted.length} pages in ${Math.round((performance.now() - started) / 1000)}s`);
}
