// m3-bindings.ts — generate matrix binding rows from the M3 active-token spine.
//
// The data is conformance/m3-tokens-2026-12-01_23-50-07.json (pinned in
// conformance/reference-pins.json): every md.comp token from the dated M3
// design-system database with its deprecation pointer, published value and any
// Compose 1.5.0 token that maps onto it. Rows are generated for ACTIVE
// (non-deprecated) tokens only. The Flutter side lives in conformance/flutter-tokens-3.50.2.json.
//
// A row is generated from three inputs: the token suffix, a rule in RULES, and a
// ComponentMap supplied by the component's binding file (fixture case, part names,
// public key prefix). A token with no rule is REFUSED and listed; nothing is guessed.
//
// Dry run:  bun scripts/conformance/m3-bindings.ts --component segmented-button
// All:      bun scripts/conformance/m3-bindings.ts --all

import reference from "../../conformance/m3-tokens-2026-12-01_23-50-07.json" with { type: "json" };
import type { Aspect, Probe } from "./matrix-types";

type SpineToken = {
  token: string;
  tokenSet: string | null;
  set: { component: string; group: "common" | "colour" | "size"; name: string | null };
  stateGroup: "enabled" | "disabled" | "hovered" | "focused" | "pressed";
  toggle: "none" | "selected" | "unselected";
  kind: string;
  value: string | null;
  colour: { role: string; light: string | null; dark: string | null } | null;
  shape: { corner: string; size: string | null } | null;
  page: string;
  read: string;
  compose: string[];
  implementations: Record<string, { value: unknown; status: string }>;
};
type SpineComponent = { name: string; url: string; tokens: SpineToken[] };

/** What a rule produces: the aspect and probe, plus whether it is a state row. */
export type Rule = {
  /** Suffix pattern, matched against the token with its md.comp.<set> prefix removed. */
  match: RegExp;
  aspect: Aspect;
  /** Build the probe from the token suffix (part names come from the component map). */
  probe: (m: RegExpMatchArray, parts: PartNames) => Probe;
  /** Rows that need the interaction driver are not generated until it lands. */
  state?: boolean;
};

/** Fixture part names. A component's binding file supplies the ones its fixture mounts. */
export type PartNames = {
  root: string;
  label: string;
  icon: string;
  paint: string;
  leading?: string;
  trailing?: string;
};

export type ComponentMap = {
  /** Fixture id, e.g. "segmented-button". */
  fixture: string;
  /** Row key prefix, usually the component id, e.g. "segmented-button". */
  id: string;
  /** Case for a token: given its suffix and set, return the fixture case id. */
  caseFor: (suffix: string, tokenSetName: string | null) => string;
  parts: PartNames;
  /** Public display name per suffix; defaults to the dsdb displayName. */
  propertyFor?: (suffix: string, token: SpineToken) => string;
  /** Row key without the component prefix; defaults to the suffix. */
  keyFor?: (suffix: string, token: SpineToken) => string;
  /** Spec section override; defaults to "Tokens & specs · <tokenSet> · <displayName>". */
  sectionFor?: (suffix: string, token: SpineToken) => string;
};

export type GeneratedRow = {
  /** The M3 token id this row measures; the matrix row id stays in `key`. */
  m3Token: string;
  key: string;
  property: string;
  aspect: Aspect;
  case: string;
  probe: Probe;
  token?: string;
  spec: { value: string | null; url: string; section: string; read: string };
};

export type Refusal = { token: string; reason: string };

const height = (part: string): Probe => ({ part, box: "height" });
const width = (part: string): Probe => ({ part, box: "width" });
const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string): Probe => css(part, "backgroundColor");
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const outline = (part: string): Probe => ({ part, outline: true });
const opacity = (part: string): Probe => ({ part, read: "opacity" });
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const gap = (part: string, relativeTo: string): Probe => ({ part, gap: "right", relativeTo });
const inset = (part: string, relativeTo: string, edge: "left" | "right"): Probe => ({ part, inset: edge, relativeTo });

/**
 * The rule table. Ordered: the first match wins. Every rule names the CSS property
 * that carries the token; a component map decides which fixture part that property
 * is read from. Adding a token family means adding a rule here, once, not a row.
 */
export const RULES: Rule[] = [
  // state layers and interaction paint
  { match: /^(pressed|focused|focus|hovered|hover|dragged)\.state-layer\.opacity$/, aspect: "colour", state: true,
    probe: (_m, p) => opacity(p.paint) },
  { match: /^(pressed|focused|focus|hovered|hover|dragged)\.state-layer\.color$/, aspect: "colour", state: true,
    probe: (_m, p) => colour(p.paint) },
  { match: /^(pressed|focused|focus|hovered|hover|dragged)\.(container\.elevation)$/, aspect: "elevation", state: true,
    probe: (_m, p) => elevation(p.root) },
  { match: /^focus\.indicator\.color$/, aspect: "focus", state: true, probe: (_m, p) => outline(p.root) },
  // selection and pointer states (mounted by the fixture or the interaction driver)
  { match: /^(selected|unselected)\.(label-text\.color)$/, aspect: "colour", state: true, probe: (_m, p) => css(p.label, "color") },
  { match: /^label-text\.(selected|unselected)\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.label, "color") },
  { match: /^(selected|pressed|hovered|dragged)\.container\.shape(\.round|\.square)?$/, aspect: "shape", state: true, probe: (_m, p) => corner(p.root) },
  { match: /^(default|narrow|wide|uniform)\.(leading|trailing)-space$/, aspect: "spacing", probe: (_m, p) => inset(p.icon, p.root, _m[2] === "leading" ? "left" : "right") },
  { match: /^(menu-item|close-button)\.(leading|trailing)-space$/, aspect: "spacing", probe: (_m, p) => css(p.root, _m[2] === "leading" ? "paddingLeft" : "paddingRight") },
  { match: /^(menu-item|close-button)\.between-space$/, aspect: "spacing", probe: (_m, p) => gap(p.root, p.root) },
  { match: /^(menu-item|close-button)\.icon-label-space$/, aspect: "spacing", probe: (_m, p) => css(p.root, "columnGap") },
  { match: /^(selected|unselected)\.(container\.color)$/, aspect: "colour", state: true, probe: (_m, p) => colour(p.root) },
  { match: /^(selected|unselected)\.(container\.opacity)$/, aspect: "colour", state: true, probe: (_m, p) => opacity(p.root) },
  { match: /^(selected|unselected)\.(with-icon\.)?icon\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.icon, "color") },
  { match: /^(selected|unselected)\.(pressed|focused|focus|hovered|hover)\.icon\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.icon, "color") },
  { match: /^(selected|unselected)\.(pressed|focused|focus|hovered|hover)\.label-text\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.label, "color") },
  { match: /^(selected|unselected)\.(pressed|focused|focus|hovered|hover)\.state-layer\.color$/, aspect: "colour", state: true, probe: (_m, p) => colour(p.paint) },
  { match: /^(pressed|focused|focus|hovered|hover|dragged)\.icon\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.icon, "color") },
  { match: /^(pressed|focused|focus|hovered|hover|dragged)\.label-text\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.label, "color") },
  { match: /^(pressed|focused|focus|hovered|hover|dragged)\.outline\.color$/, aspect: "colour", state: true, probe: (_m, p) => outline(p.root) },
  { match: /^(branded\.)?lowered\.container\.color$/, aspect: "colour", probe: (_m, p) => colour(p.root) },
  { match: /^(branded\.)?lowered\.(container\.)?elevation$/, aspect: "elevation", probe: (_m, p) => elevation(p.root) },
  { match: /^(pressed|focused|focus|hovered|hover)\.lowered\.(container\.)?elevation$/, aspect: "elevation", state: true, probe: (_m, p) => elevation(p.root) },
  { match: /^lowered\.(pressed|focused|focus|hovered|hover)\.(container\.)?elevation$/, aspect: "elevation", state: true, probe: (_m, p) => elevation(p.root) },
  { match: /^indicator\.outline\.offset$/, aspect: "focus", state: true, probe: (_m, p) => css(p.root, "outlineOffset") },
  { match: /^branded\.focus\.indicator\.(color|thickness|outline\.offset)$/, aspect: "focus", state: true, probe: (_m, p) => outline(p.root) },
  // disabled paint (fixture-mounted; measured after the interaction states per the work order)
  { match: /^disabled\.icon\.(color|opacity)$/, aspect: "colour", probe: (_m, p) => (_m[1] === "color" ? css(p.icon, "color") : opacity(p.icon)) },
  { match: /^disabled\.label-text\.(color|opacity)$/, aspect: "colour", probe: (_m, p) => (_m[1] === "color" ? css(p.label, "color") : opacity(p.label)) },
  { match: /^disabled\.outline\.(color|opacity)$/, aspect: "colour", probe: (_m, p) => outline(p.root) },
  { match: /^disabled\.container\.(color|opacity)$/, aspect: "colour", probe: (_m, p) => (_m[1] === "color" ? colour(p.root) : opacity(p.root)) },
  { match: /^selected\.disabled\.container\.(color|opacity)$/, aspect: "colour", state: true, probe: (_m, p) => (_m[1] === "color" ? colour(p.root) : opacity(p.root)) },
  { match: /^unselected\.disabled\.outline\.color$/, aspect: "colour", state: true, probe: (_m, p) => css(p.root, "borderTopColor") },
  { match: /^focus\.indicator\.thickness$/, aspect: "focus", state: true, probe: (_m, p) => css(p.root, "outlineWidth") },
  { match: /^focus\.indicator\.outline\.offset$/, aspect: "focus", state: true, probe: (_m, p) => css(p.root, "outlineOffset") },
  // geometry
  { match: /^container\.height$/, aspect: "size", probe: (_m, p) => height(p.root) },
  { match: /^container\.width$/, aspect: "size", probe: (_m, p) => width(p.root) },
  { match: /^(with-icon\.)?icon\.size$/, aspect: "size", probe: (_m, p) => width(p.icon) },
  { match: /^container\.shape(\.round|\.square)?$/, aspect: "shape", probe: (_m, p) => corner(p.root) },
  { match: /^shape$/, aspect: "shape", probe: (_m, p) => corner(p.root) },
  { match: /^inner-corner\.corner-size$/, aspect: "shape", probe: (_m, p) => corner(p.root) },
  { match: /^(pressed|selected|hovered|dragged)\.inner-corner\.corner-size$/, aspect: "shape", state: true, probe: (_m, p) => corner(p.root) },
  { match: /^corner-size$/, aspect: "shape", probe: (_m, p) => corner(p.root) },
  { match: /^leading-space$/, aspect: "spacing", probe: (_m, p) => css(p.root, "paddingLeft") },
  { match: /^trailing-space$/, aspect: "spacing", probe: (_m, p) => css(p.root, "paddingRight") },
  { match: /^icon-label-space$/, aspect: "spacing", probe: (_m, p) => css(p.root, "columnGap") },
  { match: /^between-space$/, aspect: "spacing", probe: (_m, p) => gap(p.root, p.root) },
  // colour
  { match: /^container\.color$/, aspect: "colour", probe: (_m, p) => colour(p.root) },
  { match: /^label-text\.color$/, aspect: "colour", probe: (_m, p) => css(p.label, "color") },
  { match: /^icon\.color$/, aspect: "colour", probe: (_m, p) => css(p.icon, "color") },
  { match: /^outline\.color$/, aspect: "colour", probe: (_m, p) => outline(p.root) },
  { match: /^outlined\.outline\.width$/, aspect: "size", probe: (_m, p) => outline(p.root) },
  { match: /^outlined\.outline\.color$/, aspect: "colour", probe: (_m, p) => outline(p.root) },
  { match: /^outline\.width$/, aspect: "size", probe: (_m, p) => outline(p.root) },
  { match: /^(container|icon|label-text)\.opacity$/, aspect: "colour", probe: (_m, p) => opacity(p.root) },
  // typography
  { match: /^label-text\.font$/, aspect: "typography", probe: (_m, p) => css(p.label, "fontFamily") },
  { match: /^label-text\.size$/, aspect: "typography", probe: (_m, p) => css(p.label, "fontSize") },
  { match: /^label-text\.weight$/, aspect: "typography", probe: (_m, p) => css(p.label, "fontWeight") },
  { match: /^label-text\.tracking$/, aspect: "typography", probe: (_m, p) => css(p.label, "letterSpacing") },
  { match: /^label-text\.line-height$/, aspect: "typography", probe: (_m, p) => css(p.label, "lineHeight") },
  // elevation
  { match: /^container\.elevation$/, aspect: "elevation", probe: (_m, p) => elevation(p.root) },
  { match: /^container\.shadow-color$/, aspect: "elevation", probe: (_m, p) => css(p.root, "boxShadow") },
];

/** The token set name with the component's own set prefix removed, e.g. "filled", "small". */
export const suffixOf = (token: string, tokenSetName: string | null): string => {
  const raw = tokenSetName && token.startsWith(tokenSetName + ".") ? token.slice(tokenSetName.length + 1) : token.split(".").slice(2).join(".");
  // Some size sets repeat the size segment in the token name (xsmall.xsmall.…).
  const size = raw.split(".")[0];
  return ["xsmall", "small", "medium", "large", "xlarge"].includes(size) && raw.split(".")[1] === size
    ? raw.split(".").slice(2).join(".")
    : raw;
};

/** The published value as the matrix cites it: a colour keeps its role name in display form. */
export const displayValue = (value: string | null): string | null => {
  if (!value || !value.startsWith("md.sys.color.")) return value;
  return value.slice("md.sys.color.".length).split(/[-_]/).filter(Boolean)
    .map(part => part[0]!.toUpperCase() + part.slice(1)).join("");
};

/** A display label derived from the token id, never copied from an M3 page. */
export const propertyOf = (suffix: string): string => {
  const words = suffix.split(/[.-]/).filter(Boolean);
  return words.map((word, index) => (index === 0 ? word[0]!.toUpperCase() + word.slice(1) : word)).join(" ");
};

export function generate(componentId: string, map: ComponentMap, options: { includeState?: boolean } = {}) {
  const component = (reference.components as Record<string, SpineComponent>)[componentId];
  if (!component) throw new Error(`No reference component ${componentId}`);
  const active = component.tokens;
  const rows: GeneratedRow[] = [];
  const refusals: Refusal[] = [];
  const skippedState: string[] = [];
  for (const token of active) {
    const suffix = suffixOf(token.token, token.tokenSet);
    const rule = RULES.find(r => r.match.test(suffix));
    if (!rule) { refusals.push({ token: token.token, reason: `no rule for suffix "${suffix}"` }); continue; }
    if (rule.state && !options.includeState) { skippedState.push(token.token); continue; }
    const match = suffix.match(rule.match) as RegExpMatchArray;
    const key = map.keyFor ? map.keyFor(suffix, token) : suffix;
    rows.push({
      m3Token: token.token,
      key: `${map.id}/${key}`,
      property: map.propertyFor ? map.propertyFor(suffix, token) : propertyOf(suffix),
      aspect: rule.aspect,
      case: map.caseFor(suffix, token.set),
      probe: rule.probe(match, map.parts),
      token: token.compose[0],
      spec: {
        value: displayValue(token.value),
        url: component.url,
        section: map.sectionFor ? map.sectionFor(suffix, token) : `Tokens & specs · ${token.tokenSet ?? ""} · ${propertyOf(suffix)}`,
        read: token.read,
      },
    });
  }
  return { rows, refusals, skippedState };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const name = args[args.indexOf("--component") + 1];
  const component = name && name !== "--all" ? (reference.components as Record<string, SpineComponent>)[name] : null;
  if (!component) {
    console.log(`components: ${Object.keys(reference.components).join(", ")}`);
  } else {
    console.log(`${name}: ${component.tokens.length} active tokens (${reference.read}); ${RULES.length} rules; supply a ComponentMap in the component's binding file to emit rows.`);
  }
}
