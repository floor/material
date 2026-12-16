import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import pins from "../../conformance/reference-pins.json";
import { rules as appBarRules } from "./reference-resolver/app-bar";
import { rules as badgeRules } from "./reference-resolver/badge";
import { rules as bottomAppBarRules } from "./reference-resolver/bottom-app-bar";
import { rules as bottomSheetRules } from "./reference-resolver/bottom-sheet";
import { rules as buttonRules } from "./reference-resolver/button";
import { rules as buttonGroupRules } from "./reference-resolver/button-group";
import { rules as cardRules } from "./reference-resolver/card";
import { rules as carouselRules } from "./reference-resolver/carousel";
import { rules as checkboxRules } from "./reference-resolver/checkbox";
import { rules as chipsRules } from "./reference-resolver/chips";
import { rules as datepickerRules } from "./reference-resolver/datepicker";
import { rules as dialogRules } from "./reference-resolver/dialog";
import { rules as dividerRules } from "./reference-resolver/divider";
import { rules as extendedFabRules } from "./reference-resolver/extended-fab";
import { rules as fabRules } from "./reference-resolver/fab";
import { rules as fabMenuRules } from "./reference-resolver/fab-menu";
import { rules as iconButtonRules } from "./reference-resolver/icon-button";
import { rules as listRules } from "./reference-resolver/list";
import { rules as loadingIndicatorRules } from "./reference-resolver/loading-indicator";
import { rules as menuRules } from "./reference-resolver/menu";
import { rules as navigationBarRules } from "./reference-resolver/navigation-bar";
import { rules as navigationDrawerRules } from "./reference-resolver/navigation-drawer";
import { rules as navigationRailRules } from "./reference-resolver/navigation-rail";
import { rules as progressRules } from "./reference-resolver/progress";
import { rules as radiosRules } from "./reference-resolver/radios";
import { rules as searchRules } from "./reference-resolver/search";
import { rules as segmentedButtonRules } from "./reference-resolver/segmented-button";
import { rules as selectRules } from "./reference-resolver/select";
import { rules as sideSheetRules } from "./reference-resolver/side-sheet";
import { rules as sliderRules } from "./reference-resolver/slider";
import { rules as snackbarRules } from "./reference-resolver/snackbar";
import { rules as splitButtonRules } from "./reference-resolver/split-button";
import { rules as switchRules } from "./reference-resolver/switch";
import { rules as tabsRules } from "./reference-resolver/tabs";
import { rules as textFieldRules } from "./reference-resolver/text-field";
import { rules as timepickerRules } from "./reference-resolver/timepicker";
import { rules as toolbarRules } from "./reference-resolver/toolbar";
import { rules as tooltipRules } from "./reference-resolver/tooltip";

const root = join(import.meta.dir, "../..");

export type ResolutionState = "measured" | "not-yet-measured" | "not-measurable" | "not-applicable" | "not-implemented" | "accepted-deviation" | "no-value";
type NotMeasurableReason = "motion" | "haptics" | "android-only" | "behaviour";
export type ResolutionReason = NotMeasurableReason | "missing-measurement" | "unknown-token" |
  "deprecated" | "superseded" | "not-applicable" | "unimplemented-variant" | "accepted-deviation" | "no-value";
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

/** Tokens M3 itself marks deprecated but the pinned snapshot does not flag; each names its
 * replacement and the page it was read on. They leave the denominator like not-applicable. */
export type DeprecatedTokenRule = { token: string; replacement: string; url: string; read: string };
export type SupersededRule = { prefix: string; replacement: string };
/** Tokens inherited from a shared M3 token module that M3's own page prose excludes for a specific component. */
export type NotApplicableRule = { cataloguePage: string; pattern: RegExp; reason: string };
/** M3 spec spelling typos that duplicate a correctly spelled catalogue token. Each is counted
 * once through the correctly spelled token's row, so it leaves the denominator like not-applicable
 * and names the duplicate as its replacement. */
export type SpecTypoRule = { pattern: RegExp; replacementFor: (token: string) => string; reason: string };
/** Rows the accepted-deviation ruling covers: kept in the denominator, outside measured, with the reason.
 * M3 replaced the surface-tint overlay with the surface-container roles, which this library paints
 * directly, so no separate tint layer is painted. */
export type AcceptedDeviationRule = { pattern: RegExp; key: string; issue?: number; reason: string };
export type MissingVariantRule = { pattern: RegExp; key: string; issue: number; reason?: string };
export type NotMeasurableRule = { pattern: RegExp; reason: string; reasonCode?: NotMeasurableReason };
/** Catalogue entries whose composite typography value does not resolve when the pinned value is null. */
export type NoValueRule = { pattern: RegExp; reason: string; whenNull?: boolean };

/** Rules owned by one component: `scripts/conformance/reference-resolver/<component>.ts`.
 * A component file holds only rules that match tokens of that one component; rules that span
 * components (the surface-tint deviation), or name a component with no matrix page
 * (scroll-field), stay in `sharedResolverRules` so every page hashes them. */
export type ComponentRules = {
  deprecatedTokens?: readonly DeprecatedTokenRule[];
  superseded?: readonly SupersededRule[];
  notApplicableByPage?: readonly NotApplicableRule[];
  specSpellingTypos?: readonly SpecTypoRule[];
  acceptedDeviations?: readonly AcceptedDeviationRule[];
  missingVariants?: readonly MissingVariantRule[];
  notMeasurable?: readonly NotMeasurableRule[];
  noValue?: readonly NoValueRule[];
};

export { resolverRuleDirectory, resolverRulePath } from "./resolver-rule-path";

/** Rules that match tokens of more than one component or of a component with no matrix page. */
export const sharedResolverRules: ComponentRules = {
  acceptedDeviations: [
    {
      pattern: /\.surface-tint-layer\.color$/,
      key: "surface-tint-layer",
      issue: 1239,
      reason: "Accepted deviation: M3 replaced the surface-tint overlay with the surface-container roles, which the library paints directly, so no separate tint layer is painted.",
    },
  ],
  missingVariants: [
    {
      pattern: /^md\.comp\.scroll-field\.container-(?:3|4)-digits\.min-width$/,
      key: "scroll-field/multi-digit-widths",
      issue: 1354,
    },
  ],
};

const componentRuleFiles: readonly (readonly [string, ComponentRules])[] = [
  ["app-bar", appBarRules],
  ["badge", badgeRules],
  ["bottom-app-bar", bottomAppBarRules],
  ["bottom-sheet", bottomSheetRules],
  ["button", buttonRules],
  ["button-group", buttonGroupRules],
  ["card", cardRules],
  ["carousel", carouselRules],
  ["checkbox", checkboxRules],
  ["chips", chipsRules],
  ["datepicker", datepickerRules],
  ["dialog", dialogRules],
  ["divider", dividerRules],
  ["extended-fab", extendedFabRules],
  ["fab", fabRules],
  ["fab-menu", fabMenuRules],
  ["icon-button", iconButtonRules],
  ["list", listRules],
  ["loading-indicator", loadingIndicatorRules],
  ["menu", menuRules],
  ["navigation-bar", navigationBarRules],
  ["navigation-drawer", navigationDrawerRules],
  ["navigation-rail", navigationRailRules],
  ["progress", progressRules],
  ["radios", radiosRules],
  ["search", searchRules],
  ["segmented-button", segmentedButtonRules],
  ["select", selectRules],
  ["side-sheet", sideSheetRules],
  ["slider", sliderRules],
  ["snackbar", snackbarRules],
  ["split-button", splitButtonRules],
  ["switch", switchRules],
  ["tabs", tabsRules],
  ["text-field", textFieldRules],
  ["timepicker", timepickerRules],
  ["toolbar", toolbarRules],
  ["tooltip", tooltipRules],
];

const allRules: readonly ComponentRules[] = [sharedResolverRules, ...componentRuleFiles.map(([, rules]) => rules)];
const mergedRules = {
  deprecatedTokens: allRules.flatMap(rules => rules.deprecatedTokens ?? []),
  superseded: allRules.flatMap(rules => rules.superseded ?? []),
  notApplicableByPage: allRules.flatMap(rules => rules.notApplicableByPage ?? []),
  specSpellingTypos: allRules.flatMap(rules => rules.specSpellingTypos ?? []),
  acceptedDeviations: allRules.flatMap(rules => rules.acceptedDeviations ?? []),
  missingVariants: allRules.flatMap(rules => rules.missingVariants ?? []),
  notMeasurable: allRules.flatMap(rules => rules.notMeasurable ?? []),
  noValue: allRules.flatMap(rules => rules.noValue ?? []),
};
const { superseded, notApplicableByPage, specSpellingTypos, acceptedDeviations, missingVariants, notMeasurable, noValue } = mergedRules;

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

const deprecatedTokens = new Map<string, { replacement: string; url: string; read: string }>(
  mergedRules.deprecatedTokens.map(rule => [rule.token, rule]),
);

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
  motion: "Spring physics: no CSS property can carry it; the token is measured through the runtime motion tokens after #1176.",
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
  const declared = deprecatedTokens.get(token);
  if (entry.deprecated || replacement || declared) return {
    ...base, state: "not-applicable", inDenominator: false,
    reasonCode: replacement || declared?.replacement ? "superseded" : "deprecated",
    reason: replacement ? `Superseded by ${replacement}`
      : declared ? `Deprecated in M3 in favour of ${declared.replacement} (${declared.url}, read ${declared.read})`
      : "Deprecated in the M3 catalogue",
    ...((replacement ?? declared?.replacement) && { replacement: replacement ?? declared!.replacement }),
  };
  const pageNotApplicable = notApplicableByPage.find(
    rule => rule.cataloguePage === cataloguePage && rule.pattern.test(token),
  );
  if (pageNotApplicable) return {
    ...base, state: "not-applicable", inDenominator: false,
    reasonCode: "not-applicable",
    reason: pageNotApplicable.reason,
  };
  const typo = specSpellingTypos.find(rule => rule.pattern.test(token));
  if (typo) return {
    ...base, state: "not-applicable", inDenominator: false,
    reasonCode: "not-applicable",
    reason: typo.reason,
    replacement: typo.replacementFor(token),
  };
  const deviation = acceptedDeviations.find(candidate => candidate.pattern.test(token));
  if (deviation) return {
    ...base, state: "accepted-deviation", reasonCode: "accepted-deviation",
    reason: deviation.reason, issueKey: deviation.key,
    ...(deviation.issue !== undefined && { issue: deviation.issue }),
  };
  const noValueRule = noValue.find(rule => (!rule.whenNull || value.value === null) && rule.pattern.test(token));
  if (noValueRule) {
    return {
      ...base, state: "no-value", inDenominator: false, reasonCode: "no-value",
      reason: noValueRule.reason,
    };
  }
  const variant = missingVariants.find(gap => gap.pattern.test(token));
  if (variant) return {
    ...base, state: "not-implemented", reasonCode: "unimplemented-variant",
    reason: variant.reason ?? "The current M3 variant is missing from the library",
    ...(variant.issue !== undefined && { issue: variant.issue }),
    issueKey: variant.key,
  };
  const declaredNotMeasurable = notMeasurable.find(rule => rule.pattern.test(token));
  if (declaredNotMeasurable) {
    return {
      ...base, state: "not-measurable",
      reasonCode: declaredNotMeasurable.reasonCode ?? "behaviour",
      reason: declaredNotMeasurable.reason,
    };
  }
  const reasonCode = cannotMeasure(entry);
  if (reasonCode) return { ...base, state: "not-measurable", reasonCode, reason: measurementLimits[reasonCode] };
  if (measured) return { ...base, state: "measured" };
  if (entry.value === null) {
    return {
      ...base, state: "no-value", inDenominator: false, reasonCode: "no-value",
      reason: "Committed M3 catalogue carries no resolved value for this token (a null reference value yields no-value).",
    };
  }
  return { ...base, state: "not-yet-measured", reasonCode: "missing-measurement" };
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
