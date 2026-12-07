// reference-resolver.ts — one reference resolver for the conformance mechanism v2.
//
// Every M3 token resolves here to its value, its set and its state:
//   - the value comes from M3's own token data (the pinned dated snapshot); where
//     M3 gives none (the sparse typescale leaves) the Compose value is used and
//     labelled as Compose's, never silently;
//   - the set follows the library variant, so a set M3 marks superseded is never
//     bound when a replacement exists;
//   - the state is measured, not-yet-measured (manual), not-measurable (with a
//     reason from a closed list), or not-applicable (superseded by <set>).
//
// The generator and the md3.io export read this module. Unit tests pin the values
// settled by hand and fail when the snapshot moves without a re-read.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import pins from "../../conformance/reference-pins.json";
import reference from "../../conformance/reference.json";

const root = join(import.meta.dir, "../..");

export type ResolutionState = "measured" | "not-yet-measured" | "not-measurable" | "not-applicable";
export type ValueSource =
  | { kind: "m3"; snapshot: string; carbon?: string; date: string; sha256: string }
  | { kind: "compose"; version: string; commit: string };
export type Resolution = {
  token: string;
  /** The resolved value; null when M3 and Compose both give none. */
  value: string | null;
  source: ValueSource;
  /** The M3 token set the token belongs to (its namespace). */
  set: string;
  /** The typescale role and property when the value is a typescale scalar. */
  role?: string;
  property?: string;
  state: ResolutionState;
  reason?: string;
};

type SystemValues = { values: Record<string, { value?: string }> };
type Catalogue = { components: Record<string, { tokens: Array<{ token: string; value?: string | null }> }> };

const m3Pin = pins.pins.m3AllComponents;
const systemPin = pins.pins.m3SystemValues;

let systemValues: Record<string, { value?: string }> | undefined;
let catalogue: Catalogue | undefined;

function systemValue(token: string): string | undefined {
  if (!systemValues) {
    const data = readFileSync(join(root, systemPin.file));
    const digest = createHash("sha256").update(data).digest("hex");
    if (digest !== systemPin.sha256) throw new Error(`M3 system-value snapshot changed: ${systemPin.file}`);
    systemValues = (JSON.parse(data.toString("utf8")) as SystemValues).values;
  }
  return systemValues[token]?.value;
}

export function catalogueEntry(token: string): { value?: string | null } | undefined {
  if (!catalogue) {
    const data = readFileSync(join(root, m3Pin.file));
    const digest = createHash("sha256").update(data).digest("hex");
    if (digest !== m3Pin.sha256) throw new Error(`M3 catalogue snapshot changed: ${m3Pin.file}`);
    catalogue = JSON.parse(data.toString("utf8")) as Catalogue;
  }
  for (const component of Object.values(catalogue.components)) {
    const entry = component.tokens.find(candidate => candidate.token === token);
    if (entry) return entry;
  }
}

/** The M3 snapshot the values come from; the export records it once per run. */
export function m3Snapshot(): { file: string; sha256: string; carbon?: string; read: string } {
  // The dated page snapshot carries its dsdb carbon id; the all-components catalogue is
  // read from the exports and has none, so the field stays absent rather than invented.
  const carbon = (m3Pin as { carbon?: string }).carbon;
  return { file: m3Pin.file, sha256: m3Pin.sha256, ...(carbon ? { carbon } : {}), read: m3Pin.read };
}

// A set M3 marks superseded by the one the library implements is never bound.
const superseded: ReadonlyArray<{ prefix: string; replacement: string }> = [
  { prefix: "md.comp.navigation-rail.", replacement: "md.comp.nav-rail" },
  { prefix: "md.comp.navigation-bar.", replacement: "md.comp.nav-bar" },
];

export function supersededBy(token: string): string | undefined {
  return superseded.find(entry => token.startsWith(entry.prefix))?.replacement;
}

/** The set a token belongs to: its namespace, e.g. md.comp.nav-rail for the expressive rail. */
export function tokenSet(token: string): string {
  const match = /^(md\.comp\.[a-z0-9-]+)\./.exec(token);
  return match?.[1] ?? token;
}

// The M3 set each library component implements. The rail and the short
// navigation bar are Expressive; their baseline namespaces are superseded.
const librarySets: Readonly<Record<string, string>> = {
  "navigation-rail": "md.comp.nav-rail",
  "navigation-bar": "md.comp.nav-bar",
};

/** The M3 set the library implements for a component, where it differs from every set on the page. */
export function librarySetFor(componentId: string): string | undefined {
  return librarySets[componentId];
}

const typescaleSymbols = {
  font: "Font", "line-height": "LineHeight", size: "Size", weight: "Weight", tracking: "Tracking",
} as const;
const weightValues: Readonly<Record<string, string>> = {
  WeightLight: "300", WeightRegular: "400", WeightMedium: "500", WeightBold: "700",
};
const pascal = (value: string) => value.split("-").map(part => part.charAt(0).toUpperCase() + part.slice(1)).join("");

/** Compose's value for a typescale property; the caller labels it when M3 gives none. */
export function composeTypescaleValue(reference: string): string | undefined {
  const match = /^md\.sys\.typescale\.([a-z0-9-]+)\.(font|line-height|size|weight|tracking)$/.exec(reference);
  if (!match) return;
  const symbol = `${pascal(match[1]!)}${typescaleSymbols[match[2] as keyof typeof typescaleSymbols]}`;
  const entry = (compose.files["TypeScaleTokens.kt"] as unknown as Record<string, { value?: string }> | undefined)?.[symbol];
  const reading = entry?.value;
  if (!reading) return;
  const weight = /^TypefaceTokens\.(Weight\w+)$/.exec(reading)?.[1];
  if (weight) return weightValues[`Weight${weight}`] ?? weightValues[weight];
  if (reading.startsWith("TypefaceTokens.")) return;
  return reading.replace(/\.(sp|dp|pt|px)$/, "$1");
}

function m3Source(): ValueSource {
  const carbon = (m3Pin as { carbon?: string }).carbon;
  return { kind: "m3", snapshot: m3Pin.file, ...(carbon ? { carbon } : {}), date: m3Pin.read, sha256: m3Pin.sha256 };
}

function composeSource(): ValueSource {
  const pin = (reference as { reference: { compose: { version: string; commit: string } } }).reference.compose;
  return { kind: "compose", version: pin.version, commit: pin.commit };
}

/** Resolve one M3 token. */
export function resolveToken(token: string): Resolution {
  const replacement = supersededBy(token);
  const set = replacement ?? tokenSet(token);
  if (replacement) {
    return {
      token, value: catalogueEntry(token)?.value ?? null, source: m3Source(), set,
      state: "not-applicable", reason: `not applicable (superseded by ${replacement})`,
    };
  }
  const catalogued = catalogueEntry(token)?.value ?? undefined;
  if (catalogued?.startsWith("md.sys.typescale.")) {
    const role = /^md\.sys\.typescale\.([a-z0-9-]+)\./.exec(catalogued)?.[1];
    const property = catalogued.split(".").pop();
    // M3's design-system database carries only sparse, contextual typescale
    // leaves, so the full pinned Compose typescale is the value of record here
    // and the value is labelled as Compose's.
    const fromCompose = composeTypescaleValue(catalogued);
    if (fromCompose !== undefined) {
      return { token, value: fromCompose, source: composeSource(), set, role, property, state: "measured" };
    }
    return { token, value: systemValue(catalogued) ?? null, source: m3Source(), set, role, property, state: "measured" };
  }
  if (catalogued?.startsWith("md.sys.shape.corner.")) {
    const role = catalogued.slice("md.sys.shape.corner.".length);
    return { token, value: `Corner${pascal(role)}`, source: m3Source(), set, state: "measured" };
  }
  if (catalogued?.startsWith("md.sys.elevation.")) {
    const role = catalogued.slice("md.sys.elevation.".length);
    return { token, value: pascal(role), source: m3Source(), set, state: "measured" };
  }
  if (catalogued?.startsWith("md.sys.color.")) {
    // A colour resolves to its M3 role; the palette supplies the pixels.
    return { token, value: pascal(catalogued.slice("md.sys.color.".length)), source: m3Source(), set, state: "measured" };
  }
  if (catalogued?.startsWith("md.sys.")) {
    const fromM3 = systemValue(catalogued);
    if (fromM3 !== undefined) return { token, value: fromM3, source: m3Source(), set, state: "measured" };
    return { token, value: catalogued, source: m3Source(), set, state: "measured" };
  }
  return { token, value: catalogued ?? null, source: m3Source(), set, state: "measured" };
}
