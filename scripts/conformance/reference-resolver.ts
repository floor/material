import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import pins from "../../conformance/reference-pins.json";

const root = join(import.meta.dir, "../..");

export type ResolutionState = "measured" | "not-yet-measured" | "not-measurable" | "not-applicable" | "not-implemented";
type NotMeasurableReason = "motion" | "haptics" | "android-only" | "behaviour";
export type ResolutionReason = NotMeasurableReason | "missing-measurement" | "unknown-token" |
  "deprecated" | "superseded" | "unimplemented-variant";
export type ValueSource =
  | { kind: "m3"; snapshot: string; date: string; sha256: string; carbon?: string }
  | { kind: "compose"; version: string; commit: string };
export type ExpectedValue = {
  value: string | null;
  source: ValueSource;
  /** Canonical pinned reference, when the token is not a literal. */
  reference?: string;
  role?: string;
  property?: string;
};
export type Resolution = ExpectedValue & {
  token: string;
  /** Catalogue page key, needed when more than one component shares a token ID. */
  cataloguePage?: string;
  set: string;
  setLabel?: string;
  url?: string;
  state: ResolutionState;
  inDenominator: boolean;
  reasonCode?: ResolutionReason;
  reason?: string;
  issue?: number;
  issueKey?: string;
  replacement?: string;
};
export type ResolutionContext = {
  cataloguePage?: string;
  /** Published or verified measurement evidence for this catalogue page. */
  measured?: ReadonlySet<string>;
};

type Pin = { file: string; sha256: string; read: string; carbon?: string };
type TokenEntry = {
  token: string;
  value?: string | null;
  set?: string | null;
  page?: string;
  read?: string;
  stateGroup?: string;
  toggle?: string;
  kind?: string;
  deprecated?: boolean;
};
type Catalogue = { components: Record<string, { tokens: TokenEntry[] }> };
type CatalogueEntry = TokenEntry & { cataloguePage: string };
type SystemValues = { values: Record<string, { value: string }> };

const m3Pin = pins.pins.m3AllComponents;
const systemPin = pins.pins.m3SystemValues;
let systemValues: SystemValues["values"] | undefined;
let entries: CatalogueEntry[] | undefined;
let byToken: Map<string, CatalogueEntry[]> | undefined;

function readPin<T>({ file, sha256 }: Pin): T {
  const data = readFileSync(join(root, file));
  if (createHash("sha256").update(data).digest("hex") !== sha256) throw new Error(`M3 snapshot changed: ${file}`);
  return JSON.parse(data.toString("utf8")) as T;
}

function catalogueEntries(): CatalogueEntry[] {
  return entries ??= Object.entries(readPin<Catalogue>(m3Pin).components).flatMap(([cataloguePage, component]) =>
    component.tokens.map(entry => ({ ...entry, cataloguePage })),
  );
}

export function catalogueEntry(token: string, cataloguePage?: string): CatalogueEntry | undefined {
  if (!byToken) {
    byToken = new Map();
    for (const entry of catalogueEntries()) {
      const matches = byToken.get(entry.token) ?? [];
      matches.push(entry);
      byToken.set(entry.token, matches);
    }
  }
  const matches = byToken.get(token);
  return cataloguePage ? matches?.find(entry => entry.cataloguePage === cataloguePage) : matches?.[0];
}

/** The M3 snapshot the export records once per run. */
export function m3Snapshot(): Pin {
  const { file, sha256, read, carbon } = m3Pin as Pin;
  return { file, sha256, read, ...(carbon ? { carbon } : {}) };
}

const superseded: ReadonlyArray<{ prefix: string; replacement: string }> = [
  { prefix: "md.comp.navigation-rail.", replacement: "md.comp.nav-rail" },
  { prefix: "md.comp.navigation-bar.", replacement: "md.comp.nav-bar" },
];
const missingVariants = [
  { prefix: "md.comp.fab.branded.", key: "fab/branded", issue: 1125 },
  { prefix: "md.comp.extended-fab.branded.", key: "extended-fab/branded", issue: 1126 },
  { prefix: "md.comp.full-screen-dialog.header.action.", key: "dialog/fullscreen-header-action", issue: 981 },
  { prefix: "md.comp.fab.surface.", key: "fab/surface", issue: 1154 },
  { prefix: "md.comp.elevated-card.icon.color", key: "card/icon", issue: 1155 },
  { prefix: "md.comp.filled-card.icon.color", key: "card/icon", issue: 1155 },
  { prefix: "md.comp.outlined-select.text-field.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.leading-icon.size", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.error.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.error.hover.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.error.focus.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.disabled.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.disabled.leading-icon.opacity", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.hover.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.outlined-select.text-field.focus.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.leading-icon.size", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.error.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.error.hover.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.error.focus.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.disabled.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.disabled.leading-icon.opacity", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.hover.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.filled-select.text-field.focus.leading-icon.color", key: "select/leading-icon", issue: 1168 },
  { prefix: "md.comp.carousel-item.disabled.container.color", key: "carousel/disabled-item", issue: 1147 },
  { prefix: "md.comp.outlined-card.icon.color", key: "card/icon", issue: 1155 },
] as const;

export function supersededBy(token: string): string | undefined {
  return superseded.find(entry => token.startsWith(entry.prefix))?.replacement;
}

export function tokenSet(token: string): string {
  return /^(md\.comp\.[a-z0-9-]+)\./.exec(token)?.[1] ?? token;
}

const librarySets: Readonly<Record<string, string>> = {
  "navigation-rail": "md.comp.nav-rail",
  "navigation-bar": "md.comp.nav-bar",
};

export function librarySetFor(componentId: string): string | undefined {
  return Object.hasOwn(librarySets, componentId) ? librarySets[componentId] : undefined;
}

const typescaleSymbols = {
  font: "Font", "line-height": "LineHeight", size: "Size", weight: "Weight", tracking: "Tracking",
} as const;
const weightValues: Readonly<Record<string, string>> = {
  WeightLight: "300", WeightRegular: "400", WeightMedium: "500", WeightBold: "700",
};
const pascal = (value: string) => value.split("-").map(part => part.charAt(0).toUpperCase() + part.slice(1)).join("");

/** Compose supplies a typescale scalar only when the M3 pin has no value. */
export function composeTypescaleValue(reference: string): string | undefined {
  const match = /^md\.sys\.typescale\.([a-z0-9-]+)\.(font|line-height|size|weight|tracking)$/.exec(reference);
  if (!match) return;
  const symbol = `${pascal(match[1]!)}${typescaleSymbols[match[2] as keyof typeof typescaleSymbols]}`;
  const reading = (compose.files["TypeScaleTokens.kt"] as Record<string, { value?: string }>)[symbol]?.value;
  if (!reading) return;
  const weight = /^TypefaceTokens\.(Weight\w+)$/.exec(reading)?.[1];
  if (weight) return weightValues[weight];
  if (reading.startsWith("TypefaceTokens.")) return;
  return reading.replace(/\.(sp|dp|pt|px)$/, "$1");
}

function m3Source(pin: Pin): ValueSource {
  return { kind: "m3", snapshot: pin.file, date: pin.read, sha256: pin.sha256, ...(pin.carbon && { carbon: pin.carbon }) };
}

const alias = /^md\.(?:sys|ref)\./;
const placeholders = /^(?:font|line-?height|size|weight|tracking|type)$/i;

function systemReading(reference: string): string | undefined {
  systemValues ??= readPin<SystemValues>(systemPin).values;
  const visited = new Set([reference]);
  let value = systemValues[reference]?.value;
  while (value && alias.test(value)) {
    if (visited.has(value)) throw new Error(`Cyclic M3 system alias: ${[...visited, value].join(" -> ")}`);
    visited.add(value);
    value = systemValues[value]?.value;
  }
  return value;
}

/** Resolve a pin value without confusing its expected value with evidence of a measurement. */
export function resolveReference(raw: string | null): ExpectedValue {
  const source = m3Source(m3Pin);
  if (!raw || placeholders.test(raw.trim())) return { value: null, source };
  if (!alias.test(raw)) return { value: raw, source };

  const reference = raw;
  const type = /^md\.sys\.typescale\.((?:emphasized\.)?[a-z0-9-]+)(?:\.(.+))?$/.exec(reference);
  const colour = /^md\.sys\.color\.([a-z0-9-]+)$/.exec(reference)?.[1];
  const corner = /^md\.sys\.shape\.corner(?:-value)?\.([a-z0-9-]+)(?:\.(.+))?$/.exec(reference);
  const level = /^md\.sys\.elevation\.(level[0-5])$/.exec(reference)?.[1];
  const state = /^md\.sys\.state\.([a-z-]+)\.(.+)$/.exec(reference);
  const role = type?.[1] ?? colour ?? corner?.[1] ?? level ?? state?.[1];
  const property = type?.[2] ?? corner?.[2] ?? state?.[2];
  const coordinates = { reference, ...(role && { role }), ...(property && { property }) };
  const pinned = systemReading(reference);
  if (pinned !== undefined) return { ...coordinates, value: pinned, source: m3Source(systemPin) };
  const fallback = type?.[2] ? composeTypescaleValue(reference) : undefined;
  if (fallback !== undefined) {
    const { version, commit } = compose.compose;
    return { ...coordinates, value: fallback, source: { kind: "compose", version, commit } };
  }
  const value = colour ? pascal(colour) : corner ? `Corner${pascal(corner[1]!)}`
    : level ? pascal(level) : type && !property ? pascal(type[1]!.replaceAll(".", "-")) : null;
  return { ...coordinates, value, source };
}

const measurementLimits: Record<NotMeasurableReason, string> = {
  motion: "The token describes motion, outside the static matrix measurement.",
  haptics: "A browser style measurement cannot establish haptic feedback.",
  "android-only": "The token describes an Android-only feature.",
  behaviour: "The token describes behaviour, outside the style measurement.",
};

function cannotMeasure(entry: TokenEntry): NotMeasurableReason | undefined {
  const parts = entry.token.split(".");
  if (parts.some(part => /^(?:motion|duration|easing|spring|damping|dampening|stiffness)$/.test(part)) ||
    entry.value?.startsWith("md.sys.motion.")) return "motion";
  if (parts.some(part => /^(?:haptic|haptics|vibration)$/.test(part))) return "haptics";
  if (parts.some(part => /^(?:android|android-only)$/.test(part))) return "android-only";
  if (parts.some(part => /^(?:behaviour|behavior)$/.test(part))) return "behaviour";
}

function resolveEntry(entry: CatalogueEntry, measured: boolean): Resolution {
  const { token, cataloguePage, page } = entry;
  const set = tokenSet(token);
  const value = resolveReference(entry.value ?? null);
  const base = { ...value, token, cataloguePage, set, ...(entry.set && { setLabel: entry.set }), url: page, inDenominator: true };
  const replacement = supersededBy(token);
  if (entry.deprecated || replacement) return {
    ...base, state: "not-applicable", inDenominator: false,
    reasonCode: replacement ? "superseded" : "deprecated",
    reason: replacement ? `Superseded by ${replacement}` : "Deprecated in the M3 catalogue",
    ...(replacement && { replacement }),
  };
  const variant = missingVariants.find(gap => token.startsWith(gap.prefix));
  if (variant) return {
    ...base, state: "not-implemented", reasonCode: "unimplemented-variant",
    reason: "The current M3 variant is missing from the library", issue: variant.issue, issueKey: variant.key,
  };
  const reasonCode = cannotMeasure(entry);
  if (reasonCode) return { ...base, state: "not-measurable", reasonCode, reason: measurementLimits[reasonCode] };
  return measured ? { ...base, state: "measured" }
    : { ...base, state: "not-yet-measured", reasonCode: "missing-measurement" };
}

export function resolveToken(token: string, { cataloguePage, measured }: ResolutionContext = {}): Resolution {
  const entry = catalogueEntry(token, cataloguePage);
  if (entry) return resolveEntry(entry, measured?.has(token) ?? false);
  return {
    ...resolveReference(null), token, cataloguePage, set: tokenSet(token), state: "not-yet-measured",
    inDenominator: false, reasonCode: "unknown-token", reason: "Token is absent from the pinned catalogue",
  };
}

/** Resolve every page entry, preserving borrowed tokens in both components' denominators. */
export function resolveCatalogue(measuredByPage: ReadonlyMap<string, ReadonlySet<string>> = new Map()): Resolution[] {
  return catalogueEntries().map(entry => resolveEntry(entry, measuredByPage.get(entry.cataloguePage)?.has(entry.token) ?? false));
}
