import { existsSync, readFileSync } from "node:fs";
import { embeddedProbePart } from "./probe-part-vocabulary";
import { resolve } from "node:path";
import postcss, { list, type AtRule, type Declaration, type Rule } from "postcss";
import { compileString } from "sass";
import { sassOptions } from "../build-styles";
import { componentStyles } from "../style-manifest";
import { sha256, sourceHash } from "./matrix-hash";

export type SassPaint = {
  role: string;
  channel: "css" | "rgb" | "alpha";
  part?: string;
  guards?: readonly string[];
};
export type SheetRoles = Record<string, Record<string, SassPaint[]>>;
export type SheetParts = Record<string, string>;
type SheetPropertyParts = Record<string, Record<string, string>>;
export type LiteralDeclaration = {
  value: string;
  fallbackFor?: string;
  density?: { minimum: number; step: number; fallback: number };
};
export type SheetLiterals = Record<string, Record<string, LiteralDeclaration[]>>;
export type SheetCurrentColor = Record<string, Record<string, Array<{ guards?: readonly string[] }>>>;
type SassDelivery = {
  sha256: string;
  sheets: Record<string, SheetRoles>;
  parts: Record<string, SheetParts>;
  propertyParts: Record<string, SheetPropertyParts>;
  literals: Record<string, SheetLiterals>;
  currentColor?: Record<string, SheetCurrentColor>;
};
export type SassRoleSidecar = {
  schema: 1;
  sheets: Record<string, SheetRoles>;
  sheetDigests: Record<string, { normal: string; traced: string }>;
  deliveries?: Record<string, SassDelivery>;
};
export type SassSelectorWitness = Pick<SassPaint, "role" | "channel"> & {
  selector: string;
  property: string;
  part: string;
};

// These compiler-only numbers distinguish Sass state lookups even when the real
// focus and pressed values coincide. The CSS is inspected, never rendered.
const stateMarkers = {
  hover: ["0.081731", "8.1731"],
  focus: ["0.101927", "10.1927"],
  pressed: ["0.104183", "10.4183"],
  dragged: ["0.163571", "16.3571"],
} as const;
const stateOpacity = new Map<string, string>(Object.entries(stateMarkers).map(([state, values]) => [values[0], state]));
const statePercent = new Map<string, string>(Object.entries(stateMarkers).map(([state, values]) => [values[1], state]));
const stateRole = (state: string) => `md.sys.state.${state}.state-layer-opacity`;

const typography: Readonly<Record<string, string>> = {
  font: "font", "font-size": "size", "font-weight": "weight", "line-height": "line-height", "letter-spacing": "tracking",
};
const colourProperties = /^(?:color|background-color|(?:border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|outline|caret|text-decoration)-color|-webkit-text-fill-color|fill|stroke)$/;
const corners = ["top-left", "top-right", "bottom-right", "bottom-left"];
const sides = ["top", "right", "bottom", "left"];

function systemVariable(name: string): string | undefined {
  const token = /^--mtrl-sys-(?:color-(?<colour>[\w-]+)|shape-(?:corner-)?(?<shape>[\w-]+)|typescale-(?<type>[\w-]+)-(?<metric>font-size|font-weight|line-height|letter-spacing|font)|state-(?<state>hover|focus|pressed|dragged|disabled)-state-layer-opacity|state-focus-indicator-(?<indicator>thickness|outer-offset)|elevation-level-?(?<level>[0-5]))$/.exec(name)?.groups;
  if (!token) return;
  if (token.colour) return `md.sys.color.${token.colour}`;
  if (token.shape) return `md.sys.shape.corner.${token.shape}`;
  if (token.type && token.metric) return `md.sys.typescale.${token.type}.${typography[token.metric]}`;
  if (token.state) return stateRole(token.state);
  if (token.indicator) return `md.sys.state.focus-indicator.${token.indicator}`;
  if (token.level) return `md.sys.elevation.level${token.level}`;
}

function colourMix(value: string) {
  const match = /^color-mix\((.*)\)$/s.exec(value);
  if (!match) return;
  const [space, paint, transparent, ...extra] = list.comma(match[1]!);
  if (space !== "in srgb" || !paint || transparent !== "transparent" || extra.length) return;
  const [colour, percent, ...tail] = list.space(paint);
  if (!colour || !percent?.endsWith("%") || tail.length) return;
  return { colour, percent: percent.slice(0, -1) };
}

/** Resolve one direct value. Ambiguous local variables and multi-role values give no witness. */
function directRole(value: string, locals: ReadonlyMap<string, string | undefined>, visited = new Set<string>()): string | undefined {
  const call = /^var\((.*)\)$/s.exec(value);
  if (!call) return;
  const [variable] = list.comma(call[1]!);
  if (!variable || !/^--[\w-]+$/.test(variable) || visited.has(variable)) return;
  const role = systemVariable(variable);
  if (role) return role;
  visited.add(variable);
  const local = locals.get(variable);
  if (locals.has(variable)) return local ? directRole(local, locals, visited) : undefined;
  // A component property may be set elsewhere. Its fallback alone does not
  // prove that this rule declares the role that actually paints.
  return undefined;
}

function localVariables(rule: Rule) {
  const locals = new Map<string, string | undefined>();
  for (const node of rule.nodes) {
    if (node.type !== "decl" || !node.prop.startsWith("--")) continue;
    const value = node.value.trim();
    locals.set(node.prop, !locals.has(node.prop) || locals.get(node.prop) === value ? value : undefined);
  }
  return locals;
}

function declarations(node: Declaration): Array<{ property: string; value: string }> {
  const { prop: property } = node;
  const value = node.value.trim();
  if (property === "background" && list.space(value).length === 1) return [{ property: "background-color", value }];
  if (property === "border-radius" && list.space(value).length === 1) {
    return corners.map(corner => ({ property: `border-${corner}-radius`, value }));
  }
  if (property === "border-color" && list.space(value).length === 1) {
    return [{ property, value }, ...sides.map(side => ({ property: `border-${side}-color`, value }))];
  }
  if (/^(?:outline|border(?:-(?:top|right|bottom|left))?)$/.test(property)) {
    const paint = list.space(value).filter(part => part.startsWith("var(") || part.startsWith("color-mix("));
    if (paint.length !== 1) return [{ property, value }];
    const properties = property === "border" ? sides.map(side => `border-${side}-color`) : [`${property}-color`];
    return properties.map(property => ({ property, value: paint[0]! }));
  }
  return [{ property, value }];
}

function rolesFor(property: string, value: string, locals: ReadonlyMap<string, string | undefined>): SassPaint[] {
  if (colourProperties.test(property)) {
    const mix = colourMix(value);
    const role = directRole(mix?.colour ?? value, locals);
    const state = mix && statePercent.get(String(Number(mix.percent)));
    return [
      ...(role?.startsWith("md.sys.color.") ? [{ role, channel: "rgb" as const }] : []),
      ...(state ? [{ role: stateRole(state), channel: "alpha" as const }] : []),
    ];
  }
  const state = property === "opacity" && stateOpacity.get(String(Number(value)));
  if (state) return [{ role: stateRole(state), channel: "css" }];
  const role = directRole(value, locals);
  if (!role) return [];
  return cssRoleApplies(property, role) ? [{ role, channel: "css" }] : [];
}

function cssRoleApplies(property: string, role: string): boolean {
  const metric = property === "font-family" ? "font" : typography[property];
  if (metric) return role.startsWith("md.sys.typescale.") && role.endsWith(`.${metric}`);
  if (property === "opacity") return role.startsWith("md.sys.state.") && role.endsWith(".state-layer-opacity");
  if (property === "box-shadow") return role.startsWith("md.sys.elevation.");
  if (property.endsWith("-radius")) return role.startsWith("md.sys.shape.corner.");
  return property === "outline-width" && role === "md.sys.state.focus-indicator.thickness" ||
    property === "outline-offset" && role === "md.sys.state.focus-indicator.outer-offset";
}

/** Read top-level compounds without treating a pseudo argument as an ancestor. */
function compounds(selector: string): { value: string; followsSibling: boolean }[] {
  const values: { value: string; followsSibling: boolean }[] = [];
  let start = 0;
  let followsSibling = false;
  let depth = 0;
  let quote = "";
  for (let i = 0; i < selector.length; i++) {
    const character = selector[i]!;
    if (character === "\\") { i++; continue; }
    if (quote) {
      if (character === quote) quote = "";
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[" || character === "(") {
      depth++;
    } else if (character === "]" || character === ")") {
      depth--;
    } else if (depth === 0 && /[\s>+~]/.test(character)) {
      if (i > start) {
        values.push({ value: selector.slice(start, i), followsSibling });
        followsSibling = false;
      }
      if (character === "+" || character === "~") followsSibling = true;
      start = i + 1;
    }
  }
  if (start < selector.length) values.push({ value: selector.slice(start), followsSibling });
  return values;
}

const subject = (selector: string) => compounds(selector).at(-1)?.value ?? "";
const subjectClasses = (terminal: string): string[] =>
  /^(?:[\w-]+)?((?:\.[\w-]+)+)/.exec(terminal)?.[1]?.split(".").filter(value => value.startsWith("mtrl-")) ?? [];

function componentPart(compound: string): string | undefined {
  const classes = subjectClasses(compound);
  const terminal = compound;
  const blocks = new Set(classes.map(value => value.replace(/^mtrl-/, "").split(/__|--/)[0]));
  const parts = new Set(classes.flatMap(value => /__(.+?)(?:--|$)/.exec(value)?.[1] ?? []));
  const snackbarControl = classes.includes("mtrl-button") && classes.includes("mtrl-snackbar__action") ? "action"
    : classes.includes("mtrl-icon-button") && classes.includes("mtrl-snackbar__close") ? "icon" : undefined;
  if (snackbarControl) {
    if (!terminal.includes("::")) return snackbarControl;
    if (terminal.endsWith("::before")) return `${snackbarControl}.state-layer`;
    return;
  }
  if (terminal.includes("::")) {
    if (parts.size === 1 && parts.has("track") && blocks.size === 1 && blocks.has("switch") &&
        terminal.endsWith("::after")) return "state-layer";
    if (classes.includes("mtrl-carousel__item") && parts.size === 1 && blocks.size === 1 &&
        terminal.endsWith("::before")) return "state-layer";
    if (/^\.mtrl-slider__handle(?=[:.-]).*::before$/.test(terminal)) return "handle";
    if (terminal === ".mtrl-text-field__field::before" && /^\.mtrl-text-field--filled(?=[. :])/.test(selector)) return "active-indicator";
    if (/^\.mtrl-list__action(?=[:.])[^ ]*::before$/.test(terminal) || terminal === ".mtrl-drawer__active-indicator::after") {
      return "state-layer";
    }
    if (terminal === ".mtrl-bottom-sheet__handle::before") return "drag-handle";
    // Button and Icon Button use ::before for the interaction layer.
    return blocks.size === 1 && (blocks.has("button") || blocks.has("icon-button")) &&
      parts.size === 0 && terminal.endsWith("::before") ? "state-layer" : undefined;
  }
  if (parts.size === 1) {
    const part = [...parts][0]!;
    return embeddedProbePart(blocks.size === 1 ? [...blocks][0]! : "", part);
  }
  const block = [...blocks][0];
  return parts.size === 0 && blocks.size === 1 && block && Object.hasOwn(componentStyles, block) ? "container" : undefined;
}

function selectorPart(selector: string): string | undefined {
  const chain = compounds(selector);
  const terminal = chain.at(-1)?.value ?? "";
  if (terminal === ".mtrl-text-field__field::before" && /^\.mtrl-text-field--filled(?=[. :])/.test(selector)) {
    return "active-indicator";
  }
  const owning = chain.slice(0, -1).filter((_, index) =>
    !chain.slice(index + 1).some(compound => compound.followsSibling));
  const ownerClasses = owning.flatMap(compound => subjectClasses(compound.value));
  const classes = subjectClasses(terminal);
  const part = componentPart(terminal);
  const parent = chain.length > 1 && !chain.at(-1)?.followsSibling ? chain.at(-2)?.value : undefined;
  const parentPart = parent && componentPart(parent);
  const svgPart = /^svg(?![\w-])/.test(terminal) && parentPart && /(?:^|-)icon$/.test(parentPart)
    ? parentPart : undefined;

  if (ownerClasses.includes("mtrl-toolbar__fab")) {
    if (classes.includes("mtrl-fab") && part === "container") return "fab.container";
    if (classes.includes("mtrl-fab__icon") && part === "icon" ||
        svgPart === "icon" && parent && subjectClasses(parent).includes("mtrl-fab__icon")) return "fab.icon";
  }
  const appBar = ownerClasses.some(name => /^mtrl-top-app-bar(?:--[\w-]+)?$/.test(name));
  if (appBar && !terminal.includes("::")) {
    if (/^input\[type=(?:"search"|'search'|search)\]/.test(terminal)) return "search.input-text";
    if (classes.includes("mtrl-top-app-bar__search")) return "search.container";
    if (classes.includes("mtrl-top-app-bar__search-label")) return "search.label-text";
    if (classes.includes("mtrl-search") || classes.includes("mtrl-search__container")) return "search.container";
    if (classes.includes("mtrl-search__label")) return "search.label-text";
    if (classes.includes("mtrl-search__input")) return "search.input-text";
  }
  return part ?? svgPart;
}

function conditions(rule: Rule): string[] | undefined {
  const guards: string[] = [];
  for (let parent = rule.parent; parent?.type === "atrule"; parent = (parent as AtRule).parent) {
    const { name, params } = parent as AtRule;
    if (name.endsWith("keyframes")) return;
    if (name !== "layer") guards.unshift(`@${name} ${params}`.trimEnd());
  }
  return guards;
}

export function indexSassPaint(css: string): SheetRoles {
  const sheet: SheetRoles = Object.create(null);
  postcss.parse(css).walkRules(rule => {
    const guards = conditions(rule);
    if (!guards) return;
    const locals = localVariables(rule);
    for (const node of rule.nodes) {
      if (node.type !== "decl" || node.prop.startsWith("--")) continue;
      for (const { property, value } of declarations(node)) {
        const roles = rolesFor(property, value, locals);
        if (!roles.length) continue;
        for (const selector of rule.selectors) {
          const part = selectorPart(selector);
          const properties = sheet[selector] ??= Object.create(null);
          const evidence = properties[property] ??= [];
          for (const role of roles) {
            const item = { ...role, ...(part && { part }), ...(guards.length ? { guards } : {}) };
            if (!evidence.some(row => row.role === item.role && row.channel === item.channel &&
              JSON.stringify(row.guards) === JSON.stringify(item.guards))) evidence.push(item);
          }
        }
      }
    }
  });
  return sheet;
}

/** Only explicit unguarded parts may become binder witnesses without a separate condition check. */
export function sassSelectorWitnesses(sidecar: Pick<SassRoleSidecar, "sheets">, names: readonly string[]): SassSelectorWitness[] {
  const witnesses: SassSelectorWitness[] = [];
  for (const name of names) {
    const sheet = sidecar.sheets[name];
    if (!sheet) throw new Error(`Missing Sass sidecar sheet: ${name}`);
    for (const [selector, properties] of Object.entries(sheet)) {
      for (const [property, paints] of Object.entries(properties)) {
        for (const { role, channel, part, guards } of paints) {
          if (part && !guards?.length) witnesses.push({ selector, property, role, channel, part });
        }
      }
    }
  }
  return witnesses;
}

const declarationKey = (selector: string, property: string, guards: readonly string[]) => JSON.stringify([selector, property, guards]);

function declarationIndex(css: string): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  postcss.parse(css).walkRules(rule => {
    const guards = conditions(rule);
    if (!guards) return;
    for (const node of rule.nodes) {
      if (node.type !== "decl") continue;
      for (const { property, value } of declarations(node)) {
        for (const selector of rule.selectors) {
          const key = declarationKey(selector, property, guards);
          const values = index.get(key) ?? new Set<string>();
          values.add(value);
          index.set(key, values);
        }
      }
    }
  });
  return index;
}

function assertSelectorEvidence(sheet: SheetRoles, normal: ReadonlyMap<string, Set<string>>, name: string) {
  for (const [selector, properties] of Object.entries(sheet)) {
    for (const [property, paints] of Object.entries(properties)) {
      for (const { guards } of paints) {
        if (!normal.has(declarationKey(selector, property, guards ?? []))) {
          throw new Error(`Sass trace has no normal declaration: ${name} / ${selector} / ${property}`);
        }
      }
    }
  }
}

function runtimeState(value: string) {
  const parsed = /^var\((--mtrl-sys-state-(?:hover|focus|pressed|dragged)-state-layer-opacity),\s*(\d*\.\d+)\)$/.exec(value);
  if (!parsed) return;
  return { role: systemVariable(parsed[1]!), fallback: Number(parsed[2]) };
}

function sameDeliveryValue(authored: string, actual: string, property: string, paints: readonly SassPaint[]): boolean {
  if (actual === authored) return true;
  if (property === "opacity") {
    const state = runtimeState(actual);
    return !!state && state.fallback === Number(authored) && paints.some(paint => paint.role === state.role);
  }
  const mix = colourMix(authored);
  const delivered = /^color-mix\((.*)\)$/s.exec(actual);
  if (!mix || !delivered) return false;
  const [space, paint, clear, ...extra] = list.comma(delivered[1]!);
  if (space !== "in srgb" || !paint || clear !== "transparent" || extra.length) return false;
  const [colour, percent, ...tail] = list.space(paint);
  const calc = /^calc\((var\(.+\))\s*\*\s*100%\)$/.exec(percent ?? "");
  const state = calc && runtimeState(calc[1]!);
  return !tail.length && colour === mix.colour && !!state && state.fallback === Number(mix.percent) / 100 &&
    paints.some(paint => paint.role === state.role && paint.channel === "alpha");
}

function retainDelivered(sheet: SheetRoles, normal: ReadonlyMap<string, Set<string>>, delivered: ReadonlyMap<string, Set<string>>): SheetRoles {
  const result: SheetRoles = Object.create(null);
  for (const [selector, properties] of Object.entries(sheet)) {
    for (const [property, paints] of Object.entries(properties)) {
      const typographyDeclaration = property === "font-family" || Object.hasOwn(typography, property);
      const verified = paints.filter(({ guards }) => {
        const key = declarationKey(selector, property, guards ?? []);
        const original = normal.get(key);
        const actual = delivered.get(key);
        if (!original || !actual) return false;
        // Equal computed typography can hide an overriding declaration from a different role.
        if (typographyDeclaration && original.size !== actual.size) return false;
        const scopedPaints = paints.filter(paint => JSON.stringify(paint.guards) === JSON.stringify(guards));
        return [...original].every(value => [...actual].some(candidate => sameDeliveryValue(value, candidate, property, scopedPaints)));
      });
      if (verified.length) (result[selector] ??= Object.create(null))[property] = verified;
    }
  }
  return result;
}

function structuralPart(selector: string): string | undefined {
  const part = selectorPart(selector);
  if (part === "field" && /^\.mtrl-text-field__field$/.test(subject(selector))) return "container";
  if (part === "helper" && /^\.mtrl-text-field__helper(?:\b|$)/.test(subject(selector))) return "supporting-text";
  return part;
}

/** Structural evidence never supplies a colour role or proves an interaction. */
function deliveredParts(
  normal: ReadonlyMap<string, Set<string>>,
  delivered: ReadonlyMap<string, Set<string>>,
  paint: SheetRoles,
) {
  const parts: SheetParts = Object.create(null);
  const propertyParts: SheetPropertyParts = Object.create(null);
  for (const [key, values] of normal) {
    const [selector, property, guards] = JSON.parse(key) as [string, string, string[]];
    if (guards.length) continue;
    const actual = delivered.get(key);
    if (!actual) continue;
    const exact = [...values].filter(value => actual.has(value));
    if (!exact.length) continue;
    const part = structuralPart(selector);
    if (part) parts[selector] = part;

    const terminal = subject(selector);
    // These parts can inherit color from the button. Identifying the recipient
    // does not attest the cascade winner or create a role declaration.
    const buttonRoot = /^\.mtrl-(?:button|icon-button)(?=--|[.:]|$)/.test(terminal);
    if (/^\.mtrl-(?:button__(?:text|icon)|icon-button__icon)(?=[.:]|$)/.test(terminal) ||
        (terminal === "svg" && /\.mtrl-(?:button|icon-button)__icon(?:\s*>\s*|\s+)svg$/.test(selector))) {
      if (part === "label-text" || part === "icon") {
        (propertyParts[selector] ??= Object.create(null)).color = part;
      }
    }
    if (part === "container" && buttonRoot &&
        ["color", "background-color", "border-top-color"].includes(property)) {
      (propertyParts[selector] ??= Object.create(null))[property] = part;
    }
    if (part === "state-layer" && buttonRoot &&
        (property === "opacity" || property === "background-color" && exact.includes("currentColor"))) {
      (propertyParts[selector] ??= Object.create(null))[property] = part;
    }

    // The outline segment draws the container's border. Its box is a separate part.
    if (selector === ".mtrl-text-field__outline-leading" && property === "border" &&
        exact.some(value => value.includes("var(--mtrl-text-field-outline-color,"))) {
      propertyParts[selector] = { "border-top-color": "container" };
    }
  }

  // The opacity declaration identifies the ripple surface, but its class stays
  // on the fading wave after release. Keep this out of paint and state evidence.
  const wave = ".mtrl-ripple-wave.active";
  if (paint[wave]?.opacity?.some(row => row.role === stateRole("pressed") && !row.guards?.length)) {
    parts[wave] = "state-layer";
    (propertyParts[wave] ??= Object.create(null)).opacity = "state-layer";
    const surface = ".mtrl-ripple-wave";
    const backgroundKey = declarationKey(surface, "background-color", []);
    if (normal.get(backgroundKey)?.has("currentColor") && delivered.get(backgroundKey)?.has("currentColor")) {
      (propertyParts[surface] ??= Object.create(null))["background-color"] = "state-layer";
    }
  }
  return { parts, propertyParts };
}

const literalLengthProperty = /^(?:width|height|row-gap|column-gap|padding-(?:top|right|bottom|left)|border-(?:top|bottom)-(?:left|right)-radius)$/;
const px = /^(?:0|(?:\d+|\d*\.\d+)px)$/;
const densityLength = /^max\(([\d.]+)px,\s*([\d.]+)px\s*\+\s*([\d.]+)px\s*\*\s*var\(--mtrl-density,\s*(-?\d+)\)\)$/;

/** Record fixed lengths and simple var() fallbacks without assigning a system role. */
function deliveredLiterals(normal: ReadonlyMap<string, Set<string>>, delivered: ReadonlyMap<string, Set<string>>): SheetLiterals {
  const literals: SheetLiterals = Object.create(null);
  for (const [key, values] of normal) {
    const [selector, property, guards] = JSON.parse(key) as [string, string, string[]];
    if (guards.length || !literalLengthProperty.test(property) || !selectorPart(selector)) continue;
    const actual = delivered.get(key);
    if (!actual || actual.size !== values.size || [...values].some(value => !actual.has(value))) continue;
    for (const declaration of values) {
      const fallback = /^var\((--[\w-]+),\s*(.+)\)$/.exec(declaration);
      const expression = fallback?.[2] ?? declaration;
      const dense = densityLength.exec(expression);
      if (!dense && !px.test(expression)) continue;
      const fallbackFor = fallback?.[1];
      const value = dense ? `${dense[2]}px` : expression === "0" ? "0px" : expression;
      const density = dense ? { minimum: Number(dense[1]), step: Number(dense[3]), fallback: Number(dense[4]) } : undefined;
      const properties = literals[selector] ??= Object.create(null);
      (properties[property] ??= []).push({ value, ...(fallbackFor && { fallbackFor }), ...(density && { density }) });
    }
  }
  return literals;
}

/** Attest the authored keyword at the exact declaration, without identifying its role or cascade winner. */
function deliveredCurrentColor(normal: ReadonlyMap<string, Set<string>>, delivered: ReadonlyMap<string, Set<string>>): SheetCurrentColor {
  const result: SheetCurrentColor = Object.create(null);
  for (const [key, values] of normal) {
    if (values.size !== 1) continue;
    const [value] = values;
    if (value?.toLowerCase() !== "currentcolor") continue;
    const [selector, property, guards] = JSON.parse(key) as [string, string, string[]];
    if (!colourProperties.test(property)) continue;
    const actual = delivered.get(key);
    if (actual?.size !== 1 || !actual.has(value)) continue;
    const properties = result[selector] ??= Object.create(null);
    (properties[property] ??= []).push(guards.length ? { guards } : {});
  }
  return result;
}

function deliveredStyles(root: string, names: readonly string[]) {
  const entries = [
    { path: "styles.css", names },
    ...names.flatMap(name => [
      { path: `styles/${name}.css`, names: [name] },
      { path: `elements/css/${name}.css`, names: [name] },
    ]),
  ];
  return entries.flatMap(({ path, names }) => {
    const file = resolve(root, path);
    if (!existsSync(file)) return [];
    const bytes = readFileSync(file);
    return [{ path, names, sha256: sha256(bytes), declarations: declarationIndex(bytes.toString("utf8")) }];
  });
}

const sources: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(componentStyles).map(([name, entry]) => [name, entry.source])),
  ripple: "utilities/ripple",
};
const typeConfig = '@use "abstract/emit" as trace-emit with ($typescale-tokens: true, $direction-arms: true);';
const stateConfig = Object.entries(stateMarkers).map(([state, [opacity]]) => `"${state}-state-layer-opacity":${opacity}`).join(",");
const elevationConfig = [0, 1, 2, 3, 4, 5].map(level => `"level-${level}": var(--mtrl-sys-elevation-level${level})`).join(",");
const traceConfig = `@use "abstract/variables" as trace-vars with ($state:(${stateConfig}), $elevation:(${elevationConfig}));`;

export function compileSassRoleSidecar(names = Object.keys(sources), dist?: string): SassRoleSidecar {
  const sheets: SassRoleSidecar["sheets"] = Object.create(null);
  const sheetDigests: SassRoleSidecar["sheetDigests"] = Object.create(null);
  const delivered = dist ? deliveredStyles(dist, names) : [];
  const deliveries: NonNullable<SassRoleSidecar["deliveries"]> = Object.create(null);
  for (const name of names) {
    if (!Object.hasOwn(sources, name)) throw new Error(`Unknown Sass sidecar sheet: ${name}`);
    const source = `@use "${sources[name]}";`;
    const normal = compileString(`${typeConfig}\n${source}`, sassOptions()).css;
    const values = [...stateOpacity.keys(), ...[...statePercent.keys()].map(value => value + "%")];
    if (values.some(value => normal.includes(value)) || normal.includes("--mtrl-sys-elevation-level")) {
      throw new Error(`Sass sidecar trace collides with normal CSS: ${name}`);
    }
    const traced = compileString(`${typeConfig}\n${traceConfig}\n${source}`, sassOptions()).css;
    const sheet = indexSassPaint(traced);
    const declared = declarationIndex(normal);
    assertSelectorEvidence(sheet, declared, name);
    sheets[name] = sheet;
    sheetDigests[name] = { normal: sha256(normal), traced: sha256(traced) };
    for (const asset of delivered) {
      if (!asset.names.includes(name)) continue;
      const delivery: SassDelivery = (deliveries[asset.path] ??= {
        sha256: asset.sha256, sheets: Object.create(null), parts: Object.create(null),
        propertyParts: Object.create(null), literals: Object.create(null),
      });
      const paint = retainDelivered(sheet, declared, asset.declarations);
      const { parts, propertyParts } = deliveredParts(declared, asset.declarations, paint);
      delivery.sheets[name] = paint;
      delivery.parts[name] = parts;
      if (Object.keys(propertyParts).length) delivery.propertyParts[name] = propertyParts;
      delivery.literals[name] = deliveredLiterals(declared, asset.declarations);
      const currentColor = deliveredCurrentColor(declared, asset.declarations);
      if (Object.keys(currentColor).length) (delivery.currentColor ??= Object.create(null))[name] = currentColor;
    }
  }
  return { schema: 1, sheets, sheetDigests, ...(dist && { deliveries }) };
}

if (import.meta.main) {
  const [destination, ...args] = process.argv.slice(2);
  if (!destination) throw new Error("Usage: bun run scripts/conformance/probe-sass-sidecar.ts <out.json> [--dist=<directory>] [sheet ...]");
  const names = args.filter(arg => !arg.startsWith("--dist="));
  const dist = args.find(arg => arg.startsWith("--dist="))?.slice("--dist=".length);
  const source = await sourceHash(process.cwd());
  const stamp = dist && Bun.file(resolve(dist, "source-hash"));
  if (stamp && await stamp.exists() && (await stamp.text()).trim() !== source) {
    throw new Error("Sass sidecar sources differ from the delivered build stamp");
  }
  const sidecar = compileSassRoleSidecar(names.length ? names : undefined, dist);
  await Bun.write(resolve(destination), JSON.stringify({ ...sidecar, sourceHash: source }, null, 2) + "\n");
  console.log(`Sass role sidecar: ${Object.keys(sidecar.sheets).length} sheets`);
}
