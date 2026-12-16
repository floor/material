import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import referencePins from "../../conformance/reference-pins.json";
import { canonicalJson, sha256 } from "./matrix-hash";
import { emphasizedTypography, pascal, shapeRoles, typographyRoles } from "./matrix-metrics";
import type { RowBinding, SpecReference } from "./matrix-types";
import { CHIP_PROPERTY_TABLE, contextualPropertyFor, displayValue, PROPERTY_TABLE, propertyOf, RADIO_PROPERTY_TABLE, type ComponentTables, type GeneratedSpec, type TokenMatch, type TokenState } from "./token-tables";

type SpineToken = {
  token: string;
  set: string | null;
  value: string | null;
  page: string;
  read: string;
  compose?: string[];
  deprecated?: unknown;
  stateGroup?: string;
  toggle?: string;
};
type Spine = { components: Record<string, { tokens: SpineToken[] }> };
type SystemValues = { values: Record<string, { value: string; source: string }> };

type Refusal = { token: string; reason: string };
export type NotMeasurableReason = "motion" | "haptics" | "android-only" | "behaviour";
export type GeneratedRow = RowBinding & GeneratedSpec & { element: string };
export type TokenGeneration = {
  rows: GeneratedRow[];
  manual: Refusal[];
  notMeasurable: Array<{ token: string; reason: string; declared?: boolean }>;
  /** Tokens whose M3 set is superseded by the one the library implements; out of the denominator. */
  superseded: Refusal[];
  /** Unbound tokens whose committed M3 value is null; out of the denominator. */
  noValue: Refusal[];
  counts: { total: number; placeable: number; manual: number; notMeasurable: number; superseded: number; noValue: number };
};

const require = createRequire(import.meta.url);
const root = join(import.meta.dir, "../..");
const componentName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const tokenName = /^md\.comp\.[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const sizes: Readonly<Record<string, string>> = { xsmall: "xs", small: "s", medium: "m", large: "l", xlarge: "xl" };
export function tokenSizeFor(size: string): string {
  return Object.hasOwn(sizes, size) ? sizes[size]! : size;
}
const states: Readonly<Record<string, TokenState>> = {
  rest: "rest", hovered: "hover", hover: "hover", focused: "focus-visible", focus: "focus-visible",
  "focus-visible": "focus-visible", pressed: "pressed", dragged: "dragged", disabled: "disabled",
};
const variants = new Set([
  "elevated", "filled", "tonal", "outlined", "text", "standard", "connected",
  "primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container", "surface",
]);
const railControls = new Set(["item", "menu"]);
const railLimits = new Set(["minimum", "maximum"]);
const railModes = new Set(["collapsed", "expanded"]);
const flexibleAppBars = new Set(["medium-flexible", "large-flexible"]);
const presentationVariants = new Set(["vibrant", "plain", "rich"]);
const controls = new Set(["leading-button", "trailing-button", "menu-item", "close-button"]);
const fieldFamily = /^(filled|outlined)-(text-field|select|autocomplete)$/;
const pickerControls = new Set(["period-selector", "time-selector", "time-input-field"]);
const exactVariantFixtures = new Set(["select", "text-field", "datepicker", "timepicker", "dialog", "tabs"]);
const groups = new Set([...controls, "default", "narrow", "wide", "uniform", "with-icon", "branded", "lowered", "round", "square"]);
const isFab = (id: string | undefined) => id === "fab" || id === "extended-fab";
const fabBaselineProperties = new Set([
  "container.height", "container.width", "container.shape", "icon.size",
  "leading-space", "trailing-space", "icon-label-space", "label-text",
]);
const composeFiles: Record<string, Record<string, unknown>> = compose.files;

const cataloguePath = /^conformance\/m3-tokens-[a-z0-9_.-]+\.json$/;
const catalogueIds: Readonly<Record<string, string>> = {
  "app-bars": "app-bar", badges: "badge", "bottom-sheets": "bottom-sheet", buttons: "button", "button-groups": "button-group",
  cards: "card", "date-pickers": "datepicker", dialogs: "dialog", "floating-action-button": "fab", "icon-buttons": "icon-button",
  lists: "list", menus: "menu", "progress-indicators": "progress", "radio-button": "radios", "scroll-fields": "scroll-field",
  "segmented-buttons": "segmented-button", "side-sheets": "side-sheet", sliders: "slider", "text-fields": "text-field",
  "time-pickers": "timepicker", toolbars: "toolbar", tooltips: "tooltip",
};
const componentIdFor = (id: string) => Object.hasOwn(catalogueIds, id) ? catalogueIds[id]! : id;
const selectToken = /^md\.comp\.(?:filled|outlined)-select\./;
const bottomAppBarToken = /^md\.comp\.bottom-app-bar\./;
/** Resolve a catalogue page and token to the fixture family used by the matrix. */
export function tokenComponentFor(page: string, token: string): string {
  const component = componentIdFor(page);
  if (component === "text-field" && selectToken.test(token)) return "select";
  if (component === "toolbar" && bottomAppBarToken.test(token)) return "bottom-app-bar";
  return component;
}

let pinnedComponents: Map<string, Map<string, SpineToken>> | undefined;
let pinnedValues: SystemValues["values"] | undefined;

const typographyPlaceholders = /^(?:font|line-?height|size|weight|tracking|type)$/i;

function systemValue(token: string): string | undefined {
  if (!pinnedValues) {
    const { file, sha256: expected } = referencePins.pins.m3SystemValues;
    const data = readFileSync(join(root, file));
    if (sha256(data) !== expected) throw new Error(`M3 system-value checksum mismatch: ${file}`);
    pinnedValues = (JSON.parse(data.toString("utf8")) as SystemValues).values;
  }
  return pinnedValues[token]?.value;
}

function pinnedSpine(): Map<string, Map<string, SpineToken>> {
  if (pinnedComponents) return pinnedComponents;
  const { m3: curated, ...otherPins } = referencePins.pins;
  // The curated spine supplies the richer references when the same token is in both snapshots.
  const catalogues = [curated, ...Object.values(otherPins)].filter(pin => cataloguePath.test(pin.file));
  if (!catalogues.length) throw new Error("Missing pinned M3 token catalogues");
  const components = new Map<string, Map<string, SpineToken>>();
  for (const { file, sha256: expected } of catalogues) {
    const data = readFileSync(join(root, file));
    if (sha256(data) !== expected) throw new Error(`M3 catalogue checksum mismatch: ${file}`);
    const { components: entries } = JSON.parse(data.toString("utf8")) as Spine;
    for (const [page, { tokens }] of Object.entries(entries)) {
      for (const token of tokens) {
        if (token.deprecated) continue;
        // These export pages each contain two separate matrix component families.
        const id = tokenComponentFor(page, token.token);
        const byId = components.get(id) ?? new Map<string, SpineToken>();
        const existing = byId.get(token.token);
        if (!existing) byId.set(token.token, token);
        // The curated export writes a symbol name ("Weight", "Size") where a
        // typography property token has a system reference. A catalogue that
        // publishes the reference fills that value; the curated record keeps
        // its page and read date.
        else if (typographyPlaceholders.test((existing.value ?? "").trim()) &&
          token.value && !typographyPlaceholders.test(token.value.trim())) {
          byId.set(token.token, { ...existing, value: token.value });
        }
        components.set(id, byId);
      }
    }
  }
  pinnedComponents = components;
  return components;
}

export function pinnedComponentIds(): string[] {
  return [...pinnedSpine().keys()].sort();
}

const typescaleSymbols = {
  font: "Font", "line-height": "LineHeight", size: "Size", weight: "Weight", tracking: "Tracking",
} as const;
const weightValues: Readonly<Record<string, string>> = {
  WeightLight: "300", WeightRegular: "400", WeightMedium: "500", WeightBold: "700",
};

// The M3 site type scale is the primary reference where it and Compose round a
// tracking value differently: the library paints the site value
// (src/styles/abstract/_variables.scss, $typescale), so a part that follows the
// site scale is a match, not a drift. Read on m3.material.io's type-scale-tokens
// page on 2026-12-07; Compose TypeScaleTokens.kt at the 1.5.0 pin rounds these
// three to -0.2/0.2/0.2 sp.
const siteTracking: Readonly<Record<string, string>> = {
  "display-large": "-0.25px", "title-medium": "0.15px", "body-medium": "0.25px",
};

/** Resolve an md.sys.typescale role property through the pinned Compose typescale, not the dsdb leaf. */
function composeTypescaleValue(value: string): string | undefined {
  const match = /^md\.sys\.typescale\.([a-z0-9-]+)\.(font|line-height|size|weight|tracking)$/.exec(value);
  if (!match) return;
  const [, role, property] = match;
  if (property === "tracking" && siteTracking[role!]) return siteTracking[role!];
  const symbol = `${pascal(role!)}${typescaleSymbols[property as keyof typeof typescaleSymbols]}`;
  const entry = (compose.files["TypeScaleTokens.kt"] as unknown as Record<string, { value?: string }> | undefined)?.[symbol];
  const reading = entry?.value;
  if (!reading) return;
  const weight = /^TypefaceTokens\.(Weight\w+)$/.exec(reading)?.[1];
  if (weight) return weightValues[`Weight${weight}`] ?? weightValues[weight] ?? undefined;
  if (reading.startsWith("TypefaceTokens.")) return;
  return reading.replace(/\.(sp|dp|pt|px)$/, "$1");
}

function specValue(value: string | null): string | null {
  if (!value || typographyPlaceholders.test(value.trim())) return null;
  const shadow = /^md\.sys\.elevation\.(level[0-5])$/.exec(value)?.[1];
  if (shadow) return pascal(shadow);
  const shape = /^md\.sys\.shape\.corner(?:-value)?\.([a-z-]+)$/.exec(value)?.[1];
  if (shape && shapeRoles.some(role => role === shape)) return `Corner${pascal(shape)}`;
  const type = /^md\.sys\.typescale\.([a-z-]+)$/.exec(value)?.[1];
  if (type && typographyRoles.some(role => role === type)) return pascal(type);
  const emphasized = /^md\.sys\.typescale\.emphasized\.([a-z-]+)$/.exec(value)?.[1];
  if (emphasized) {
    const role = `Emphasized${pascal(emphasized)}`;
    if (Object.hasOwn(emphasizedTypography, role)) return role;
  }
  const typescale = value.startsWith("md.sys.typescale.") ? composeTypescaleValue(value) : undefined;
  return typescale ?? (value.startsWith("md.sys.") ? systemValue(value) : undefined) ?? displayValue(value);
}

function tokenSpec(token: SpineToken): SpecReference {
  // A directional corner (`.top`, `.start`, `.end`) is not a shape role. The
  // role is the corner size; the probe reads that edge.
  const edgeShape = token.value === "md.sys.shape.corner.extra-large.top"
      && token.token === "md.comp.sheet.bottom.docked.container.shape" ? "CornerExtraLarge"
    : token.value === "md.sys.shape.corner.large.start"
      && token.token === "md.comp.sheet.side.docked.modal.container.shape" ? "CornerLarge"
    : token.value === "md.sys.shape.corner.large.end"
      && token.token === "md.comp.navigation-drawer.container.shape" ? "CornerLarge"
    : token.value === "md.sys.shape.corner.large.top"
      && token.token === "md.comp.navigation-drawer.bottom.container.shape" ? "CornerLargeTop"
    : undefined;
  const resolved = edgeShape ?? specValue(token.value);
  const bound = /\.(min|max)-spacing$/.exec(token.token)?.[1];
  const value = resolved?.endsWith("dp") && bound ? `${resolved} (${bound === "min" ? "minimum" : "maximum"})` : resolved;
  return { value, url: token.page, section: `Tokens & specs · ${token.token}`, read: token.read };
}

/** The reference checker verifies generated citations against the active token at its pin. */
export function generatedTokenSpec(componentId: string, token: string): SpecReference | undefined {
  const id = componentId === "timepicker" && token.startsWith("md.comp.scroll-field.") ? "scroll-field" : componentIdFor(componentId);
  const record = pinnedSpine().get(id)?.get(token);
  return record && tokenSpec(record);
}

/** Component owners add only their own module. A missing table leaves approved rows alone. */
export function loadComponentTables(componentId: string): ComponentTables | undefined {
  if (!componentName.test(componentId)) throw new Error(`Invalid component id: ${componentId}`);
  const path = join(import.meta.dir, "token-tables", `${componentIdFor(componentId)}.ts`);
  if (!existsSync(path)) return;
  const { default: tables } = require(path) as { default?: ComponentTables };
  if (!tables?.parts || !Array.isArray(tables.cases)) throw new Error(`${componentId}: expected default ComponentTables`);
  return tables;
}

function excluded(parts: readonly string[]): NotMeasurableReason | undefined {
  if (parts.some(part => /^(?:motion|duration|easing|spring|damping|dampening|stiffness)$/.test(part))) return "motion";
  if (parts.some(part => /^(?:haptic|haptics|vibration)$/.test(part))) return "haptics";
  if (parts.some(part => /^(?:android|android-only)$/.test(part))) return "android-only";
  if (parts.some(part => /^(?:behaviour|behavior)$/.test(part))) return "behaviour";
}

const chipFamilies = new Set(["assist-chip", "filter-chip", "input-chip", "suggestion-chip", "chips"]);
const chipAttachments = {
  "with-icon": "with-icon", "with-leading-icon": "with-leading-icon",
  "with-trailing-icon": "with-trailing-icon", "with-avatar": "with-avatar",
} as const;

export function parseTokenGrammar(token: Pick<SpineToken, "token" | "set" | "stateGroup" | "toggle">):
  { match: TokenMatch; tail: string } | undefined {
  if (!tokenName.test(token.token) || (token.set?.startsWith("md.comp.") && !token.token.startsWith(token.set + "."))) return;
  const [, , name, ...parts] = token.token.split(".");
  const rail = name === "nav-rail" || name === "navigation-rail";
  const drawer = name === "navigation-drawer";
  const navigation = rail || drawer || name === "nav-bar" || name === "navigation-bar";
  const tab = name === "primary-navigation-tab" || name === "secondary-navigation-tab";
  const menu = name === "menus" || name === "menu";
  const list = name === "list";
  const toolbar = name === "toolbar";
  const appBar = name === "app-bar";
  const sheet = name === "sheet";
  const chip = !!name && chipFamilies.has(name);
  const fab = isFab(name);
  const brandedFab = fab && parts.includes("branded");
  const tonalFabColour = fab && /^tonal[ ,]+(primary|secondary|tertiary)$/.exec(token.set ?? "")?.[1];
  const setVariant = tonalFabColour ? `${tonalFabColour}-container`
    : token.set?.split(/[ ,]+/).find(part => variants.has(part) || presentationVariants.has(part));
  const checkbox = name === "checkbox";
  const field = fieldFamily.exec(name ?? "");
  const date = name === "date-picker" || name === "date-input";
  const time = name === "time-picker" || name === "time-input" || name === "time-pickers";
  const dialog = name === "dialog" || name === "full-screen-dialog";
  const tooltipVariant = /^(plain|rich)-tooltip$/.exec(name ?? "")?.[1];
  const search = name === "search-bar" || name === "search-view";
  const searchVariant = name === "search-bar" ? "bar" : name === "search-view" ? "view" : undefined;
  const match: TokenMatch = { state: "rest", variant: field?.[1] ?? setVariant ?? tooltipVariant ?? searchVariant };
  // The Material Baseline menu uses the singular list-item namespace.
  if (name === "menu" && parts[0] === "list-item") match.variant ??= "baseline";
  if (chip) match.group = name;
  if (sheet) {
    const family = parts.shift();
    if ((family !== "bottom" && family !== "side") || (token.set && token.set !== family)) return;
    if (parts[0] === "docked" || parts[0] === "detached") {
      if (parts.shift() === "detached") match.scope = "detached";
    }
  }
  if (field && field[2] !== "text-field") {
    const family = parts.shift();
    if (family === "menu") match.scope = "popup";
    else if (family !== "text-field") return;
  }
  if (date) {
    const presentation = parts.shift();
    if (presentation !== "docked" && presentation !== "modal") return;
    if (name === "date-input" && presentation !== "modal") return;
    match.variant = name === "date-input" ? "modal-input" : presentation;
  }
  if (time) {
    const family = parts[0];
    match.variant = name === "time-picker" ? "dial" : name === "time-input" ? "input"
      : family === "scroll-field" || family === "separator" ? "scroll" : family === "inline" ? "inline" : "expressive";
    if (family === "inline") parts.shift();
  }
  if (dialog) match.variant = name === "dialog" ? "basic" : "fullscreen";
  const tail: string[] = [];
  let interaction = false;
  for (const raw of parts) {
    const part = raw === "list-item" && !date ? "menu-item"
      : (navigation || tab) && raw === "active" ? "selected" : (navigation || tab) && raw === "inactive" ? "unselected" : raw;
    if (menu && (part === "with-leading-icon" || part === "with-trailing-icon")) {
      match.scope = part;
      if (name === "menu") match.variant = "baseline";
    } else if (list && (part === "expressive" || part === "segmented")) {
      match.scope ??= "segmented";
    } else if (list && (part === "expand" || part === "reorder" || part === "reveal")) {
      match.scope = part;
    } else if (list && (part === "one-line" || part === "two-line" || part === "three-line")) {
      match.scope = part;
    } else if ((field || checkbox) && part === "error" && !match.scope) {
      match.scope = "error";
    } else if (field && part === "populated" && !match.scope) {
      match.scope = "populated";
    } else if (date && (part === "range-selection" || part === "year-selection")) {
      match.scope = part;
    } else if (time && pickerControls.has(part) && !tail.length) {
      match.group = part;
    } else if (time && part === "24h-vertical" && !tail.length) {
      match.scope = "24h";
      match.orientation = "vertical";
    } else if (dialog && (part === "with-divider" || part === "with-icon" || part === "on-scroll")) {
      match.scope = part;
    } else if (chip && Object.hasOwn(chipAttachments, part)) {
      const chipAttachment = chipAttachments[part as keyof typeof chipAttachments];
      if (match.scope && match.scope !== chipAttachment) return;
      match.scope = chipAttachment;
    } else if (chip && name === "chips" && (part === "filter" || part === "input")) {
      match.group = `${part}-chip`;
    } else if (Object.hasOwn(sizes, part)) {
      const size = tokenSizeFor(part);
      if (match.size && match.size !== size) return;
      match.size = size;
    } else if (Object.hasOwn(states, part)) {
      const state = states[part]!;
      if (interaction && match.state !== state) return;
      match.state = state;
      interaction = true;
    } else if (variants.has(part) || (chip && part === "flat") || (presentationVariants.has(part) && (menu || toolbar || !!tooltipVariant)) ||
      (rail && railModes.has(part)) || (appBar && flexibleAppBars.has(part)) ||
      ((sheet || drawer) && part === "modal") ||
      (brandedFab && part === "branded")) {
      if (match.variant && match.variant !== part) return;
      match.variant = part;
    } else if (part === "selected" || part === "unselected") {
      if (match.toggle && match.toggle !== part) return;
      match.toggle = part;
    } else if ((navigation || toolbar || menu || time) && !tail.length && (part === "vertical" || part === "horizontal")) {
      if (match.orientation && match.orientation !== part) return;
      match.orientation = part;
    } else if ((rail && (part === "modal" || part === "full-width" || part === "no-label" || part === "short")) ||
      (toolbar && (part === "floating" || part === "docked")) ||
      (appBar && (part === "on-scroll" || part === "with-subtitle"))) {
      if (match.scope && match.scope !== part) return;
      match.scope = part;
    } else if (fab && part === "lowered") {
      match.emphasis = part;
    } else if (groups.has(part) || (tab && part === "with-label-text") ||
      (navigation && railControls.has(part)) || (rail && railLimits.has(part)) ||
      (toolbar && part === "fab")) {
      if (match.group && match.group !== part) return;
      match.group = part;
    } else {
      const property = navigation && part === "indicator" && match.toggle === "selected" && !interaction
        ? "active-indicator" : part;
      if (property === "active-indicator" || property === "badge" || property === "large-badge") match.partGroup = property;
      tail.push(property);
    }
  }
  const state = token.stateGroup && Object.hasOwn(states, token.stateGroup) ? states[token.stateGroup] : undefined;
  if (state) {
    if (interaction && match.state !== state) return;
    match.state = state;
  }
  if (token.toggle === "selected" || token.toggle === "unselected") {
    if (match.toggle && match.toggle !== token.toggle) return;
    match.toggle = token.toggle;
  }
  if (chip) {
    match.variant ??= "flat";
    if (tail[0] === "leading-icon") match.scope ??= "with-leading-icon";
    if (tail[0] === "trailing-icon") match.scope ??= "with-trailing-icon";
    if (tail[0] === "avatar") match.scope ??= "with-avatar";
  }
  if (search && tail[0] === "avatar") match.scope ??= "avatar";
  if (search && tail[0] === "contained" && tail[1] === "background") match.scope ??= "fullscreen";
  if (menu && match.group === "menu-item" && tail[0] === "supporting-text") match.scope ??= "supporting";
  if (menu && (tail[0] === "group" || tail[0] === "first-child" || tail[0] === "last-child")) match.scope ??= "grouped";
  if (menu && tail[0] === "cascading-menu-indicator") match.scope ??= "submenu";
  if (list && match.scope === "segmented" && tail[0] === "leading-image") match.scope = "segmented-image";
  if (list && !match.scope) {
    if (tail[0] === "leading-avatar" || tail[0] === "leading-avatar-label") match.scope = "with-avatar";
    if (tail[0] === "leading-image") match.scope = "image";
    if (tail[0] === "leading-video") match.scope = tail[1] === "shape" ? "segmented-video" : "video";
    if (match.group === "menu-item" && (tail[0] === "top-space" || tail[0] === "bottom-space")) match.scope = "segmented";
    if (tail[0] === "trailing-supporting-text") match.scope = "metadata";
  }
  if (dialog && tail[0] === "subhead") match.scope ??= "with-subtitle";
  if (appBar && tail[0] === "subtitle") match.scope ??= "with-subtitle";
  // The fab branded set spells the indicator offset without the `focus.` prefix
  // (md.comp.fab.branded.indicator.outline.offset), and an indicator only
  // paints on the focused control, so the row reads the focus case — the same
  // state: true the m3-bindings rule table gives this tail.
  if (fab && match.state === "rest" && tail[0] === "indicator") match.state = "focus-visible";
  return { match, tail: tail.join(".") };
}

function caseFor(tables: ComponentTables, match: TokenMatch, componentId: string, tail: string): { fixtureCase: string } | { reason: string } {
  const fab = isFab(componentId);
  // The baseline geometry can use the default color's unsized rest fixture.
  const fabBaseline = fab && match.state === "rest" && !match.variant && !match.size &&
    !match.group && !match.emphasis && fabBaselineProperties.has(tail);
  const ranked = tables.cases.flatMap(entry => {
    const scoped = entry.onlyProperties ?? entry.properties;
    if (scoped && !scoped.includes(tail)) return [];
    const expected = entry.match;
    // Older tooltip tables name the presentation in the case ID.
    const variant = expected.variant ?? (componentId === "tooltip" ? /^(plain|rich)\//.exec(entry.fixtureCase)?.[1] : undefined);
    if ((expected.state ?? "rest") !== match.state || expected.toggle !== match.toggle ||
      expected.orientation !== match.orientation || expected.scope !== match.scope ||
      expected.emphasis !== match.emphasis) return [];
    const baselineFallback = fabBaseline && expected.variant === "primary-container";
    if (fab && (expected.size !== match.size || (expected.variant !== match.variant && !baselineFallback))) return [];
    if (componentId === "chips" && (expected.group !== match.group || expected.variant !== match.variant)) return [];
    if (match.variant && (railModes.has(match.variant) || flexibleAppBars.has(match.variant) ||
      presentationVariants.has(match.variant) || match.variant === "branded" || match.variant === "modal" ||
      componentId === "menu" || componentId.endsWith("-sheet") || exactVariantFixtures.has(componentId)) &&
      variant !== match.variant) return [];
    if (match.group && expected.group !== match.group && (railControls.has(match.group) || railLimits.has(match.group) ||
      match.group === "fab" ||
      (controls.has(match.group) && match.state !== "rest"))) return [];
    if ((componentId === "timepicker" || componentId === "select" && match.scope === "popup") &&
      expected.group !== match.group) return [];
    const dimensions = ["group", "variant", "size", "partGroup"] as const;
    if (dimensions.some(key => expected[key] !== undefined && expected[key] !== match[key] &&
      !(key === "variant" && baselineFallback))) return [];
    const rank = baselineFallback ? -1
      : dimensions.filter(key => expected[key] !== undefined).length + Number(!!entry.properties);
    return [{ fixtureCase: entry.fixtureCase, rank }];
  });
  const rank = Math.max(...ranked.map(entry => entry.rank));
  const candidates = [...new Set(ranked.filter(entry => entry.rank === rank).map(entry => entry.fixtureCase).filter(Boolean))];
  if (candidates.length === 1) return { fixtureCase: candidates[0]! };
  return { reason: candidates.length > 1 ? `ambiguous fixture case: ${candidates.join(", ")}` : "no matching fixture case" };
}

function partFor(parts: ComponentTables["parts"], part: string, tail: string, match: TokenMatch, componentId: string): string | undefined {
  const { group, state, orientation, scope, variant, emphasis, toggle } = match;
  const names = [tail, part];
  const qualified = (prefix: string) => names.map(name => `${prefix}.${name}`);
  const heldPaint = state === "pressed" && part.endsWith("state-layer");
  const parent = isFab(componentId) || variant === "branded" ? variant ?? group : group;
  const context = [parent, orientation, scope, emphasis].filter(Boolean).join(".");
  const prefixes = [...new Set([context, parent].filter((prefix): prefix is string => !!prefix))];
  const specific = state ? prefixes.flatMap(prefix => qualified(`${prefix}.${state}`)) : [];
  const byGroup = heldPaint ? [] : prefixes.flatMap(prefix => [...qualified(prefix), ...(part === "container" ? [prefix] : [])]);
  const fieldPopup = componentId === "select" && scope === "popup";
  const generic = fieldPopup || group && (controls.has(group) || railControls.has(group) || group === "fab")
    ? [] : [...(state ? qualified(state) : []), ...(heldPaint ? [] : names)];
  const keys = [...specific, ...byGroup, ...generic];
  const byToggle = toggle && (componentId === "datepicker" || componentId === "timepicker")
    ? keys.map(key => `${toggle}.${key}`) : [];
  for (const key of [...byToggle, ...keys]) {
    if (Object.hasOwn(parts, key) && parts[key]?.trim()) return parts[key];
  }
}

function composeToken(token: SpineToken): string | undefined {
  return token.compose?.find(citation => {
    const [file, symbol] = citation.split(".");
    const symbols = composeFiles[`${file}.kt`];
    return !!symbols && !!symbol && Object.hasOwn(symbols, symbol);
  });
}

export function tokenPropertyFor(component: string, tail: string, match: TokenMatch) {
  const rules = component === "chips" ? CHIP_PROPERTY_TABLE : component === "radios" ? RADIO_PROPERTY_TABLE : undefined;
  const direct = rules && Object.hasOwn(rules, tail) ? rules[tail]
    : Object.hasOwn(PROPERTY_TABLE, tail) ? PROPERTY_TABLE[tail] : undefined;
  return contextualPropertyFor(component, tail, match) ?? direct;
}

export function generateComponentRows(componentId: string, tables = loadComponentTables(componentId)): TokenGeneration {
  componentId = componentIdFor(componentId);
  const tokens = pinnedSpine().get(componentId);
  if (!tokens) throw new Error(`Unknown or unpinned M3 component ID: ${componentId}`);
  const rows: GeneratedRow[] = [];
  const manual: Refusal[] = [];
  const notMeasurable: TokenGeneration["notMeasurable"] = [];
  const superseded: Refusal[] = [];
  const noValue: Refusal[] = [];
  // A deprecated baseline token namespace must not be measured against the
  // library's M3 Expressive implementation (navigation rail and bar split into
  // a separate baseline namespace in the dsdb).
  const baselineOnly: Record<string, string> = {
    "navigation-rail": "md.comp.navigation-rail.",
    "navigation-bar": "md.comp.navigation-bar.",
  };
  const expressiveSet: Record<string, string> = {
    "navigation-rail": "md.comp.nav-rail",
    "navigation-bar": "md.comp.nav-bar",
  };
  for (const source of tokens.values()) {
    const token = source.token;
    const baselinePrefix = baselineOnly[componentId];
    if (baselinePrefix && token.startsWith(baselinePrefix)) {
      superseded.push({ token, reason: `not applicable (superseded by ${expressiveSet[componentId]})` });
      continue;
    }
    if (componentId === "split-button" && /^md\.comp\.button\.[^.]+\.(?:selected|unselected)\./.test(token)) {
      superseded.push({
        token,
        reason: "Not applicable to split button: unlike toggle buttons, the split button color doesn't change when selected; only a state layer is applied (https://m3.material.io/components/split-button/specs, read 2026-12-09).",
      });
      continue;
    }
    if (componentId === "tooltip" && /^md\.comp\.rich-tooltip\.(?:supporting-text|subhead|action\.label-text)\.type$/.test(token) && !source.value) {
      continue;
    }
    const exclusion = (componentId === "timepicker" || componentId === "scroll-field") && source.value?.startsWith("md.sys.motion.")
      ? "motion" : excluded(token.split("."));
    if (exclusion) {
      notMeasurable.push({ token, reason: exclusion });
      continue;
    }
    const addManual = (reason: string) => manual.push({ token, reason });
    const declared = tables?.declared?.find(rule => token === rule.suffix || token.endsWith("." + rule.suffix));
    if (declared) { notMeasurable.push({ token, reason: declared.reason, declared: true }); continue; }
    const exception = tables?.manual?.find(rule => token === rule.suffix || token.endsWith("." + rule.suffix));
    if (exception) { addManual(exception.reason); continue; }
    const parsed = parseTokenGrammar(source);
    if (!parsed) { addManual("unrecognised or ambiguous token name"); continue; }
    const { tail, match } = parsed;
    const aliases = tables?.propertyAliases;
    const rule = aliases && Object.hasOwn(aliases, tail) ? aliases[tail]! : tail;
    const property = tokenPropertyFor(componentId, rule, match);
    if (!property) { addManual(`no property rule for "${tail}"`); continue; }
    if (!tables) { addManual("no component table"); continue; }
    const spec = tokenSpec(source);
    if (source.value === null) {
      noValue.push({ token, reason: "no resolved M3 value" });
      continue;
    }
    if (!spec.value || spec.value.startsWith("md.sys.")) {
      addManual(`no resolved M3 value for ${source.value}`);
      continue;
    }
    if (/^Google Sans(?: Text)?$/i.test(spec.value)) {
      addManual("font-family comparison needs a shared font contract");
      continue;
    }
    const selected = caseFor(tables, match, componentId, tail);
    if ("reason" in selected) { addManual(`${selected.reason} for ${JSON.stringify(match)}`); continue; }
    const part = partFor(tables.parts, property.part, tail, match, componentId);
    if (!part) { addManual(`no fixture part for "${property.part}" in ${JSON.stringify(match)}`); continue; }
    let probeMatch = match;
    if (/^(?:inner|outer)-corner\./.test(tail) && match.group !== "leading-button" && match.group !== "trailing-button") {
      if (componentId !== "split-button" || (part !== "leading" && part !== "trailing")) {
        addManual("corner token does not identify a split-button half");
        continue;
      }
      probeMatch = { ...match, group: `${part}-button` };
    }
    let probe = property.probe(part, probeMatch);
    if ("style" in probe && probe.style === "fontFamily") {
      addManual("font-family comparison needs a shared font contract");
      continue;
    }
    if ("relativeTo" in probe) {
      const relativeTo = partFor(tables.parts, probe.relativeTo, probe.relativeTo, match, componentId);
      if (!relativeTo) {
        addManual(`no fixture reference part for "${probe.relativeTo}"`);
        continue;
      }
      probe = { ...probe, relativeTo };
    }
    if ("box" in probe && spec.value.endsWith("%")) {
      addManual("percentage box measurement needs a reference box");
      continue;
    }
    rows.push({
      key: `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
      property: propertyOf(tail),
      aspect: property.aspect,
      case: selected.fixtureCase,
      probe,
      ...(match.variant && { variant: match.variant }),
      token: composeToken(source),
      m3Token: token,
      element: part,
      spec,
    });
  }
  return { rows, manual, notMeasurable, superseded, noValue, counts: {
    total: tokens.size, placeable: rows.length, manual: manual.length, notMeasurable: notMeasurable.length,
    superseded: superseded.length, noValue: noValue.length,
  } };
}

/** Approved objects and order are preserved. Distinct M3 tokens may read the same part. */
export function appendGeneratedRows(
  approved: readonly RowBinding[], rows: readonly GeneratedRow[], approvedTokenIds: Iterable<string> = [],
): RowBinding[] {
  const keys = new Set(approved.map(row => row.key));
  const tokens = new Set([...approved.map(row => row.m3Token), ...approvedTokenIds]);
  const citation = (row: RowBinding) => canonicalJson([row.token, row.case, row.aspect, row.probe]);
  const citations = new Set(approved.filter(row => row.token).map(citation));
  return [...approved, ...rows.filter(row => !keys.has(row.key) && !tokens.has(row.m3Token) &&
    (!row.token || !citations.has(citation(row))))];
}


if (import.meta.main) {
  const [componentId, format] = process.argv.slice(2);
  if (!componentId || (format && format !== "--json") || process.argv.length > 4) {
    throw new Error("Usage: bun scripts/conformance/token-generator.ts <component|--list> [--json]");
  }
  if (componentId === "--list") {
    const ids = pinnedComponentIds();
    console.log(format === "--json" ? JSON.stringify(ids) : ids.join("\n"));
  } else {
    const result = generateComponentRows(componentId);
    const { total, placeable, manual, notMeasurable, superseded } = result.counts;
    if (format === "--json") console.log(JSON.stringify(result, null, 2));
    else console.log(`${componentId}: total ${total}, placeable ${placeable}, manual ${manual}, notMeasurable ${notMeasurable}, superseded ${superseded}`);
  }
}
