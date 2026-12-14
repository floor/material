import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import pins from "../../conformance/reference-pins.json";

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

/** Tokens M3 itself marks deprecated but the pinned snapshot does not flag; each names its
 * replacement and the page it was read on. They leave the denominator like not-applicable. */
const deprecatedTokens = new Map<string, { replacement: string; url: string; read: string }>([
  ["md.comp.list.divider.color", {
    replacement: "md.comp.divider.color",
    url: "https://m3.material.io/components/lists/specs",
    read: "2026-11-19",
  }],
]);
const superseded: ReadonlyArray<{ prefix: string; replacement: string }> = [
  { prefix: "md.comp.navigation-rail.", replacement: "md.comp.nav-rail" },
  { prefix: "md.comp.navigation-bar.", replacement: "md.comp.nav-bar" },
];
/** Tokens inherited from a shared M3 token module that M3's own page prose excludes for a specific component. */
const notApplicableByPage: ReadonlyArray<{ cataloguePage: string; pattern: RegExp; reason: string }> = [
  {
    cataloguePage: "split-button",
    pattern: /^md\.comp\.button\.[^.]+\.(?:selected|unselected)\./,
    reason: "Not applicable to split button: unlike toggle buttons, the split button color doesn't change when selected; only a state layer is applied (https://m3.material.io/components/split-button/specs, read 2026-12-09).",
  },
  {
    cataloguePage: "date-pickers",
    pattern: /^md\.comp\.date-(?:picker|input)\..+\.type$/,
    reason: "noValue (composite-typography ruling, 2026-12-09): the composite .type token's M3 value does not resolve (pinned null in the catalogue, https://m3.material.io/components/date-pickers/specs, read 2026-12-06); its individual metrics — size, weight, line-height, tracking, color — are measured as distinct tokens. Outside the total.",
  },
  {
    cataloguePage: "time-pickers",
    pattern: /^md\.comp\.time-picker\.clock-dial\.(?:shape|color)\.ignore$/,
    reason: "Not applicable: M3 spec table marks these two clock-dial entries .ignore (https://m3.material.io/components/time-pickers/specs, read 2026-12-06).",
  },
];
/** M3 spec spelling typos that duplicate a correctly spelled catalogue token. Each is counted
 * once through the correctly spelled token's row, so it leaves the denominator like not-applicable
 * and names the duplicate as its replacement. */
const specSpellingTypos: ReadonlyArray<{ pattern: RegExp; replacementFor: (token: string) => string; reason: string }> = [
  {
    pattern: /^md\.comp\.date-picker\.modal\.range-selection\.date\.in-range\.(?:hover|focus|pressed)\.state-layer\.opcaity$/,
    replacementFor: token => token.replace("opcaity", "opacity"),
    reason: "M3 spec spelling typo duplicating the correctly spelled .state-layer.opacity token (https://m3.material.io/components/date-pickers/specs, read 2026-12-06); counted once.",
  },
];
/** Rows the accepted-deviation ruling covers: kept in the denominator, outside measured, with the reason.
 * M3 replaced the surface-tint overlay with the surface-container roles, which this library paints
 * directly, so no separate tint layer is painted. The superseded baseline sets keep their
 * not-applicable state: they leave the denominator under their own rule. The two date picker rows
 * follow the design decisions #1069 and #1074. */
const acceptedDeviations: ReadonlyArray<{ pattern: RegExp; key: string; issue?: number; reason: string }> = [
  {
    pattern: /\.surface-tint-layer\.color$/,
    key: "surface-tint-layer",
    issue: 1239,
    reason: "Accepted deviation: M3 replaced the surface-tint overlay with the surface-container roles, which the library paints directly, so no separate tint layer is painted.",
  },
  {
    pattern: /^md\.comp\.date-picker\.modal\.container\.height$/,
    key: "datepicker/modal-height",
    issue: 1069,
    reason: "Accepted deviation: M3's modal container height reads 524dp, but M3 accessibility asks for 48dp day targets and six weeks do not fit in 524; Compose uses 568dp. The library keeps 568dp (#1069, closed not planned 2026-12-09).",
  },
  {
    pattern: /^md\.comp\.date-picker\.modal\.range-selection\.active-indicator\.container\.shape$/,
    key: "datepicker/range-band",
    issue: 1074,
    reason: "Accepted deviation: M3's range diagrams draw a continuous band and Compose draws a rect, which leaves the corner-full token unused; the library keeps the square band (#1074, closed not planned 2026-12-09).",
  },
];
const missingVariants: ReadonlyArray<{ pattern: RegExp; key: string; issue: number; reason?: string }> = [
  { pattern: /^md\.comp\.fab\.branded\./, key: "fab/branded", issue: 1125 },
  { pattern: /^md\.comp\.extended-fab\.branded\./, key: "extended-fab/branded", issue: 1126 },
  { pattern: /^md\.comp\.full-screen-dialog\.header\.action\./, key: "dialog/fullscreen-header-action", issue: 981 },
  {
    pattern: /^md\.comp\.menus\.horizontal\./,
    key: "menu/horizontal",
    issue: 1134,
  },
  {
    pattern: /^md\.comp\.menus\.(?:[\w-]+\.)*icon-button\./,
    key: "menu/owned-icon-button",
    issue: 1135,
  },
  {
    pattern: /^(?:md\.comp\.menus\.(?:[\w-]+\.)*menu-item\.(?:[\w-]+\.)*trailing-icon\.|md\.comp\.menu\.list-item\.with-trailing-icon\.)/,
    key: "menu/trailing-icon-slot",
    issue: 1136,
  },
  {
    pattern: /^md\.comp\.(?:filled|outlined|elevated)-card\.icon\.size$/,
    key: "card/owned-icon",
    issue: 1378,
    reason: "Card paints no token-sized icon of its own. Header and footer actions append caller-supplied content (src/components/card/content.ts:187–197 and 257–267).",
  },
  {
    pattern: /^md\.comp\.carousel-item\.container\.shadow-color$/,
    key: "carousel/item-rest-shadow",
    issue: 1380,
    reason: "The carousel item at rest paints a surface fill with no elevation shadow (src/styles/components/_carousel.scss:60–71).",
  },
  {
    pattern: /^md\.comp\.menus\.(?:standard|vibrant)\.section-label-text\.color$/,
    key: "menu/section-label",
    issue: 1383,
    reason: "The menu has no section-label element.",
  },
  {
    pattern: /^md\.comp\.carousel-item\.(?:hover|focus|pressed)\.state-layer\.(?:color|opacity)$/,
    key: "carousel/item-state-layer",
    issue: 1146,
  },
  {
    pattern: /^md\.comp\.carousel-item\.disabled\.container\.(?:color|elevation|opacity)$/,
    key: "carousel/disabled-item",
    issue: 1147,
  },
  {
    pattern: /^md\.comp\.carousel-item\.with-outline\.(?:(?:disabled\.)?outline\.opacity|(?:(?:disabled|pressed|focus|hover)\.)?outline\.color|outline\.width)$/,
    key: "carousel/outlined-item",
    issue: 1148,
  },
  {
    pattern: /^md\.comp\.loading-indicator\.container\.color$/,
    key: "loading-indicator/default-container-paint",
    issue: 1150,
  },
  {
    pattern: /^md\.comp\.list\.list-item\.(?:selected\.dragged\.(?:state-layer\.opacity|container\.expressive\.shape|(?:leading-icon|trailing-icon|state-layer|label-text)\.color)|dragged\.(?:state-layer\.opacity|container\.(?:elevation|expressive\.shape)|(?:leading-icon\.icon|trailing-icon\.icon|state-layer|label-text)\.color))$/,
    key: "list/drag",
    issue: 1141,
  },
  {
    pattern: /^md\.comp\.list\.reorder\.list-item\.(?:shape|(?:container|label-text|overline|supporting-text|trailing-supporting-text|leading-icon|trailing-icon|state-layer|drop-zone)\.color|shadow-color|state-layer\.opacity)$/,
    key: "list/reorder",
    issue: 1142,
  },
  {
    pattern: /^md\.comp\.list\.reveal\.list-item\.(?:container\.(?:shape|color)|segmented\.container\.shape|icon-button\.(?:icon\.color|(?:pressed|focused|hovered)\.state-layer\.color|(?:action\.)?container\.shape|container\.color)|action\.icon-button\.(?:icon\.color|container\.color|(?:pressed|focused|hovered)\.state-layer\.color))$/,
    key: "list/reveal",
    issue: 1143,
  },
  { pattern: /^md\.comp\.list\.expand\.(?:container\.shape|trailing-icon\.shape|expanded\.list-item\.(?:segmented\.container\.color|container\.color)|(?:expanded|collapsed)\.list-item\.trailing-icon\.(?:container|icon)\.color)$/, key: "list/expand", issue: 1144 },
  { pattern: /^md\.comp\.navigation-drawer\.bottom\.container\.shape$/, key: "navigation-drawer/bottom", issue: 1161 },
  { pattern: /^md\.comp\.nav-rail\.collapsed\.narrow\.container\.width$/, key: "navigation-rail/narrow", issue: 1162 },
  { pattern: /^md\.comp\.nav-rail\.item\.active-indicator\.trailing-space$/, key: "navigation-rail/content-width-indicator", issue: 1163 },
  {
    pattern: /^md\.comp\.slider\.(?:disabled\.)?(?:stop-indicator\.color-selected|active\.stop-indicator\.container\.(?:color|opacity))$/,
    key: "slider/active-stop-indicator",
    issue: 1166,
  },
  {
    pattern: /^md\.comp\.slider\.with-overlap\.handle\.outline\.(?:width|color)$/,
    key: "slider/overlap-handle-outline",
    issue: 1167,
  },
  {
    pattern: /^md\.comp\.slider\.(?:with-tick-marks\.|label\.(?:container\.|label-text\.(?!type$))|handle\.(?:elevation|shadow-color)$)/,
    key: "slider/baseline",
    issue: 1680,
    reason: "Pre-Expressive Material 3 baseline slider (28dp Primary teardrop label, 2dp 0.38-opacity tick marks, elevated circular handle) is not implemented; the library implements the Material 3 Expressive slider.",
  },  { pattern: /^md\.comp\.(?:extended-)?fab\.surface\./, key: "fab/surface", issue: 1154 },
  {
    pattern: /^md\.comp\.fab\.small\./,
    key: "fab/small",
    issue: 1662,
    reason: "3.0.0 removed the 40dp small FAB size (deprecated in M3 Expressive: \"Small FAB — Not recommended. Use a larger size\", https://m3.material.io/components/floating-action-button/specs, read 2026-12-13).",
  },
  {
    pattern: /^md\.comp\.extended-fab\.(?:icon-label-space|trailing-space|label-text|(?:primary|secondary|tertiary)\.label-text\.(?:font|size|line-height|tracking))$/,
    key: "extended-fab/baseline",
    issue: 1671,
    reason: "The library implements M3 Expressive small, medium and large extended FABs (TitleMedium, 16dp padding, 8dp gap), not the deprecated baseline extended FAB (LabelLarge, 20dp trailing padding, 12dp gap; https://m3.material.io/components/extended-fab/specs, read 2026-12-13).",
  },
  { pattern: /^md\.comp\.(?:elevated|filled|outlined)-card\.icon\.color$/, key: "card/icon", issue: 1155 },
  { pattern: /^md\.comp\.(?:outlined|filled)-select\.text-field\.(?:error\.)?(?:hover\.|focus\.|disabled\.)?leading-icon\.(?:color|opacity|size)$/, key: "select/leading-icon", issue: 1168 },
  { pattern: /^md\.comp\.app-bar\.(?:small|medium|large)\.subtitle\.font$/, key: "app-bar/subtitle", issue: 1236 },
  { pattern: /^md\.comp\.sheet\.side\.detached\.container\.shape$/, key: "side-sheet/detached", issue: 1237 },
  {
    pattern: /^md\.comp\.sheet\.side\.docked\.divider\.color$/,
    key: "side-sheet/docked-divider",
    issue: 1379,
    reason: "The docked side sheet does not paint a divider.",
  },
  {
    pattern: /^md\.comp\.switch\.handle\.shadow-color$/,
    key: "switch/handle-shadow",
    issue: 1393,
    reason: "The switch handle does not paint a shadow.",
  },
  { pattern: /^md\.comp\.dialog\.with-icon\.icon\.(?:color|size)$/, key: "dialog/with-icon", issue: 1238 },
  { pattern: /^md\.comp\.full-screen-dialog\.(?:header\.on-scroll\.container\.(?:color|elevation)|action-bar\.on-scroll\.container\.elevation)$/, key: "full-screen-dialog/on-scroll", issue: 1238 },
  {
    pattern: /^(?:md\.comp\.(?:filled|outlined)-autocomplete\.menu\.|md\.comp\.filled-autocomplete\.text-field\.(?:leading-icon\.size|focus\.active-indicator\.height)$|md\.comp\.outlined-autocomplete\.text-field\.(?:container\.color|hover\.label-text\.color|focus\.outline\.width|(?:error\.)?hover\.state-layer\.(?:color|opacity))$)/,
    key: "text-field/autocomplete-menu",
    issue: 1306,
  },
  {
    pattern: /^md\.comp\.date-picker\.docked\.menu-button\.disabled\.icon\.(?:color|opacity)$/,
    key: "date-picker/disabled-menu-button-icon",
    issue: 1312,
  },
  { pattern: /^md\.comp\.rich-tooltip\.subhead\./, key: "tooltip/subhead", issue: 1158 },
  { pattern: /^md\.comp\.rich-tooltip\.action\./, key: "tooltip/action", issue: 1159 },
  {
    pattern: /^md\.comp\.time-pickers\.(?:dial\.(?!selector\.transition$)|inline\.(?:scroll-field\.items\.gap$|period-selector\.(?:width|selected\.shape)$))/,
    key: "time-pickers/expressive-dial-layout",
    issue: 1318,
  },
  { pattern: /^md\.comp\.(?:filled|outlined)-select\.menu\.list-item\.with-trailing-icon\.trailing-icon\.(?:color|size)$/, key: "select/menu-trailing-icon", issue: 1334 },
  {
    pattern: /^md\.comp\.scroll-field\.container-(?:3|4)-digits\.min-width$/,
    key: "scroll-field/multi-digit-widths",
    issue: 1354,
  },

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
  if (/^md\.comp\.rich-tooltip\.(?:supporting-text|subhead|action\.label-text)\.type$/.test(token) && value.value === null) {
    return {
      ...base, state: "no-value", inDenominator: false, reasonCode: "no-value",
      reason: "Composite typography token has no resolved M3 typescale value.",
    };
  }
  const variant = missingVariants.find(gap => gap.pattern.test(token));
  if (variant) return {
    ...base, state: "not-implemented", reasonCode: "unimplemented-variant",
    reason: variant.reason ?? "The current M3 variant is missing from the library",
    ...(variant.issue !== undefined && { issue: variant.issue }),
    issueKey: variant.key,
  };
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
