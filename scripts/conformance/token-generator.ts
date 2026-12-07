import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import referencePins from "../../conformance/reference-pins.json";
import { canonicalJson, sha256 } from "./matrix-hash";
import type { RowBinding, SpecReference } from "./matrix-types";
import { displayValue, PROPERTY_TABLE, propertyOf, type ComponentTables, type GeneratedSpec, type TokenMatch, type TokenState } from "./token-tables";

type SpineToken = {
  token: string;
  set: string | null;
  value: string | null;
  page: string;
  read: string;
  compose?: string[];
  deprecated?: unknown;
};
type Spine = { components: Record<string, { tokens: SpineToken[] }> };

type Refusal = { token: string; reason: string };
export type NotMeasurableReason = "motion" | "haptics" | "android-only" | "behaviour";
export type GeneratedRow = RowBinding & GeneratedSpec & { element: string };
export type TokenGeneration = {
  rows: GeneratedRow[];
  manual: Refusal[];
  notMeasurable: Array<{ token: string; reason: NotMeasurableReason }>;
  counts: { total: number; placeable: number; manual: number; notMeasurable: number };
};

const require = createRequire(import.meta.url);
const root = join(import.meta.dir, "../..");
const componentName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const tokenName = /^md\.comp\.[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const sizes: Readonly<Record<string, string>> = { xsmall: "xs", small: "s", medium: "m", large: "l", xlarge: "xl" };
const states: Readonly<Record<string, TokenState>> = {
  rest: "rest", hovered: "hover", hover: "hover", focused: "focus-visible", focus: "focus-visible",
  "focus-visible": "focus-visible", pressed: "pressed", dragged: "dragged", disabled: "disabled",
};
const variants = new Set([
  "elevated", "filled", "tonal", "outlined", "text", "standard", "connected",
  "primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container", "surface",
]);
const controls = new Set(["leading-button", "trailing-button", "menu-item", "close-button"]);
const groups = new Set([...controls, "default", "narrow", "wide", "uniform", "with-icon", "branded", "lowered", "round", "square"]);
const composeFiles: Record<string, Record<string, unknown>> = compose.files;

const cataloguePath = /^conformance\/m3-tokens-[a-z0-9_.-]+\.json$/;
let pinnedComponents: Map<string, Map<string, SpineToken>> | undefined;
function pinnedSpine(): Map<string, Map<string, SpineToken>> {
  if (pinnedComponents) return pinnedComponents;
  const catalogues = Object.values(referencePins.pins).filter(pin => cataloguePath.test(pin.file));
  if (!catalogues.length) throw new Error("Missing pinned M3 token catalogues");
  const components = new Map<string, Map<string, SpineToken>>();
  for (const { file, sha256: expected } of catalogues) {
    const data = readFileSync(join(root, file));
    if (sha256(data) !== expected) throw new Error(`M3 catalogue checksum mismatch: ${file}`);
    const { components: entries } = JSON.parse(data.toString("utf8")) as Spine;
    for (const [component, { tokens }] of Object.entries(entries)) {
      const byId = components.get(component) ?? new Map<string, SpineToken>();
      for (const token of tokens) {
        if (!token.deprecated && !byId.has(token.token)) byId.set(token.token, token);
      }
      components.set(component, byId);
    }
  }
  pinnedComponents = components;
  return components;
}

function tokenSpec(token: SpineToken): SpecReference {
  return { value: displayValue(token.value), url: token.page, section: `Tokens & specs · ${token.token}`, read: token.read };
}

/** The reference checker verifies generated citations against the active token at its pin. */
export function generatedTokenSpec(componentId: string, token: string): SpecReference | undefined {
  const record = pinnedSpine().get(componentId)?.get(token);
  return record && tokenSpec(record);
}

/** Component owners add only their own module. A missing table leaves approved rows alone. */
export function loadComponentTables(componentId: string): ComponentTables | undefined {
  if (!componentName.test(componentId)) throw new Error(`Invalid component id: ${componentId}`);
  const path = join(import.meta.dir, "token-tables", `${componentId}.ts`);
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

function parse(token: SpineToken): { match: TokenMatch; tail: string } | undefined {
  if (!tokenName.test(token.token) || (token.set?.startsWith("md.comp.") && !token.token.startsWith(token.set + "."))) return;
  const parts = token.token.split(".").slice(3);
  const match: TokenMatch = { state: "rest" };
  const tail: string[] = [];
  let interaction = false;
  for (const raw of parts) {
    const part = raw === "list-item" ? "menu-item" : raw;
    if (Object.hasOwn(sizes, part)) {
      const size = sizes[part]!;
      if (match.size && match.size !== size) return;
      match.size = size;
    } else if (Object.hasOwn(states, part)) {
      const state = states[part]!;
      if (interaction && match.state !== state) return;
      match.state = state;
      interaction = true;
    } else if (variants.has(part)) {
      if (match.variant && match.variant !== part) return;
      match.variant = part;
    } else if (part === "selected" || part === "unselected") {
      if (match.toggle && match.toggle !== part) return;
      match.toggle = part;
    } else if (groups.has(part)) {
      if (match.group && match.group !== part) return;
      match.group = part;
    } else {
      tail.push(part);
    }
  }
  return { match, tail: tail.join(".") };
}

function caseFor(tables: ComponentTables, match: TokenMatch): { fixtureCase: string } | { reason: string } {
  const ranked = tables.cases.flatMap(entry => {
    const expected = entry.match;
    if ((expected.state ?? "rest") !== match.state || expected.toggle !== match.toggle) return [];
    if (match.group && controls.has(match.group) && match.state !== "rest" && expected.group !== match.group) return [];
    const dimensions = ["group", "variant", "size"] as const;
    if (dimensions.some(key => expected[key] !== undefined && expected[key] !== match[key])) return [];
    return [{ fixtureCase: entry.fixtureCase, rank: dimensions.filter(key => expected[key] !== undefined).length }];
  });
  const rank = Math.max(...ranked.map(entry => entry.rank));
  const candidates = [...new Set(ranked.filter(entry => entry.rank === rank).map(entry => entry.fixtureCase).filter(Boolean))];
  if (candidates.length === 1) return { fixtureCase: candidates[0]! };
  return { reason: candidates.length > 1 ? `ambiguous fixture case: ${candidates.join(", ")}` : "no matching fixture case" };
}

function partFor(parts: ComponentTables["parts"], part: string, tail: string, match: TokenMatch): string | undefined {
  const { group, state } = match;
  const names = [tail, part];
  const qualified = (prefix: string) => names.map(name => `${prefix}.${name}`);
  const heldPaint = state === "pressed" && part === "state-layer";
  const specific = group && state ? qualified(`${group}.${state}`) : [];
  const byGroup = group && !heldPaint ? [...qualified(group), ...(part === "container" ? [group] : [])] : [];
  const generic = group && controls.has(group)
    ? [] : [...(state ? qualified(state) : []), ...(heldPaint ? [] : names)];
  for (const key of [...specific, ...byGroup, ...generic]) {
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

export function generateComponentRows(componentId: string, tables = loadComponentTables(componentId)): TokenGeneration {
  const tokens = pinnedSpine().get(componentId);
  if (!tokens) throw new Error(`No pinned M3 component: ${componentId}`);
  const rows: GeneratedRow[] = [];
  const manual: Refusal[] = [];
  const notMeasurable: TokenGeneration["notMeasurable"] = [];
  for (const source of tokens.values()) {
    const token = source.token;
    const exclusion = excluded(token.split("."));
    if (exclusion) {
      notMeasurable.push({ token, reason: exclusion });
      continue;
    }
    const addManual = (reason: string) => manual.push({ token, reason });
    const exception = tables?.manual?.find(rule => token === rule.suffix || token.endsWith("." + rule.suffix));
    if (exception) { addManual(exception.reason); continue; }
    const parsed = parse(source);
    if (!parsed) { addManual("unrecognised or ambiguous token name"); continue; }
    const { tail, match } = parsed;
    const property = Object.hasOwn(PROPERTY_TABLE, tail) ? PROPERTY_TABLE[tail] : undefined;
    if (!property) { addManual(`no property rule for "${tail}"`); continue; }
    if (!tables) { addManual("no component table"); continue; }
    const selected = caseFor(tables, match);
    if ("reason" in selected) { addManual(`${selected.reason} for ${JSON.stringify(match)}`); continue; }
    const part = partFor(tables.parts, property.part, tail, match);
    if (!part) { addManual(`no fixture part for "${property.part}" in ${JSON.stringify(match)}`); continue; }
    let probeMatch = match;
    if (/^(?:inner|outer)-corner\./.test(tail) && match.group !== "leading-button" && match.group !== "trailing-button") {
      if (componentId !== "split-button" || (part !== "leading" && part !== "trailing")) {
        addManual("corner token does not identify a split-button half");
        continue;
      }
      probeMatch = { ...match, group: `${part}-button` };
    }
    rows.push({
      key: `m3/${token.slice("md.comp.".length).replaceAll(".", "/")}`,
      property: propertyOf(tail),
      aspect: property.aspect,
      case: selected.fixtureCase,
      probe: property.probe(part, probeMatch),
      ...(match.variant && { variant: match.variant }),
      token: composeToken(source),
      m3Token: token,
      element: part,
      spec: tokenSpec(source),
    });
  }
  return { rows, manual, notMeasurable, counts: {
    total: tokens.size, placeable: rows.length, manual: manual.length, notMeasurable: notMeasurable.length,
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
    throw new Error("Usage: bun scripts/conformance/token-generator.ts <component> [--json]");
  }
  const result = generateComponentRows(componentId);
  const { total, placeable, manual, notMeasurable } = result.counts;
  if (format === "--json") console.log(JSON.stringify(result, null, 2));
  else console.log(`${componentId}: total ${total}, placeable ${placeable}, manual ${manual}, notMeasurable ${notMeasurable}`);
}
