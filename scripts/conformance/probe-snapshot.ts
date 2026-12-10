import type { CDPSession, Page } from "playwright";
import type { Case, Part } from "./measure";

export type Rect = { x: number; y: number; width: number; height: number };
export type Paint = {
  visible: boolean;
  opacity: number;
  width: number | null;
  height: number | null;
  background: boolean;
  border: string[];
  outline: boolean;
};
export type CascadeStylesheet = {
  sourceURL: string | null;
  isInline: boolean;
  startLine: number | null;
  startColumn: number | null;
};
export type ResolvedCustomProperty = {
  name: string;
  value: string | null;
  branch: "defined" | "fallback" | "unresolved";
  sourceNode: string;
  selector: string;
  origin: string;
  stylesheet: CascadeStylesheet | null;
};
export type CascadeDeclaration = {
  property: string;
  value: string;
  important?: boolean;
  inherited: boolean;
  sourceNode: string;
  selector: string;
  origin: string;
  stylesheet: CascadeStylesheet | null;
  customProperties: ResolvedCustomProperty[];
  currentColor?: Omit<CascadeDeclaration, "currentColor">;
};
export type CascadeMap = Partial<Record<string, CascadeDeclaration>>;
export type HeldNodeProof = {
  node: string;
  classes: string[];
  matchedStateSelectors: string[];
  paintsLayer: boolean;
};
export type SnapshotPseudo = {
  id: string;
  pseudo: string;
  ownText: string;
  rect: Rect | null;
  parts: string[];
  style: Record<string, string>;
  selectors: string[];
  paint: Paint;
  cascade?: CascadeMap;
};
export type SnapshotNode = {
  id: string;
  parent: string | null;
  tag: string;
  attributes: Record<string, string>;
  parts: string[];
  rect: Rect;
  ownText: string;
  svgCurrentColor: Array<"fill" | "stroke">;
  style: Record<string, string>;
  selectors: string[];
  paint: Paint;
  cascade?: CascadeMap;
  pseudos: SnapshotPseudo[];
};
export type DeclaredProbeGap = {
  part: string;
  reason: string;
  disposition: "literal" | "fixture-gap";
};

export type SnapshotCase = {
  id: string;
  state: NonNullable<Case["state"]>;
  declaredGaps?: readonly DeclaredProbeGap[];
  context: {
    scheme: NonNullable<Case["scheme"]>;
    density: number;
    zoom: number;
    viewport: { width: number; height: number };
    config: unknown;
    keys: string[];
  };
  proof: {
    status: "verified" | "unverified";
    witnesses: Array<{ kind: "driver" | "fixture" | "native" | "rest"; node: string | null; selector: string | null }>;
    held?: {
      state: NonNullable<Case["state"]>;
      nodes: HeldNodeProof[];
    };
  };
  parts: Record<string, string | null>;
  nodes: SnapshotNode[];
};

type ProtocolNode = {
  nodeId: number;
  nodeType: number;
  localName: string;
  attributes?: string[];
  shadowRootType?: string;
  children?: ProtocolNode[];
  shadowRoots?: ProtocolNode[];
  pseudoElements?: Array<{ pseudoType: string; nodeId: number }>;
};
export type ProtocolSourceRange = {
  startLine: number;
  startColumn: number;
  endLine?: number;
  endColumn?: number;
};
export type ProtocolCSSProperty = {
  name: string;
  value: string;
  important?: boolean;
  implicit?: boolean;
  disabled?: boolean;
  parsedOk?: boolean;
  range?: ProtocolSourceRange;
};
export type ProtocolCSSStyle = {
  styleSheetId?: string;
  cssProperties: ProtocolCSSProperty[];
  shorthandEntries?: Array<{ name: string; value: string; important?: boolean }>;
};
export type MatchedRules = Array<{
  matchingSelectors: number[];
  rule: {
    styleSheetId?: string;
    origin: string;
    selectorList: { selectors: Array<{ text: string }> };
    style: ProtocolCSSStyle;
  };
}>;
export type MatchedStyles = {
  inlineStyle?: ProtocolCSSStyle;
  attributesStyle?: ProtocolCSSStyle;
  matchedCSSRules?: MatchedRules;
  pseudoElements?: Array<{ pseudoType: string; matches: MatchedRules }>;
};
export type StyleSheetMeta = {
  origin: string;
  sourceURL: string | null;
  isInline: boolean;
};

export const CASCADE_PROPERTIES = [
  "color",
  "background-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "fill",
  "stroke",
  "opacity",
] as const;

const INHERITED_PROPERTIES = new Set<string>(["color", "fill", "stroke"]);

const SHORTHANDS_FOR: Readonly<Record<string, readonly string[]>> = {
  "background-color": ["background"],
  "border-top-color": ["border-top", "border-color", "border"],
  "border-right-color": ["border-right", "border-color", "border"],
  "border-bottom-color": ["border-bottom", "border-color", "border"],
  "border-left-color": ["border-left", "border-color", "border"],
  "outline-color": ["outline"],
};

type RawDeclaration = {
  property: string;
  value: string;
  important: boolean;
  selector: string;
  origin: string;
  stylesheet: CascadeStylesheet | null;
  sourceNode: string;
};

type RawNodeCascade = {
  parent: string | null;
  props: Map<string, RawDeclaration>;
  custom: Map<string, RawDeclaration>;
};

const makeStylesheet = (
  styleSheetId: string | undefined,
  range: ProtocolSourceRange | undefined,
  sheets: ReadonlyMap<string, StyleSheetMeta>,
): CascadeStylesheet | null => {
  const meta = styleSheetId ? sheets.get(styleSheetId) : undefined;
  if (!meta && !range) return null;
  return {
    sourceURL: meta?.sourceURL ?? null,
    isInline: meta?.isInline ?? false,
    startLine: range?.startLine ?? null,
    startColumn: range?.startColumn ?? null,
  };
};

const splitTopLevelCommas = (input: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts;
};

const isTransparentColor = (value: string): boolean => {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "transparent") return true;
  const slash = /\/\s*([\d.]+)(%)?\s*\)$/.exec(trimmed);
  if (slash) return Number(slash[1]) === 0;
  const rgba = /^(?:rgba|hsla)\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/.exec(trimmed);
  return rgba !== null && Number(rgba[1]) === 0;
};

const parseMixArm = (arm: string): { color: string; weight?: number } => {
  const trimmed = arm.trim();
  const trailing = /^(.*\S)\s+([\d.]+)%$/.exec(trimmed);
  if (trailing) return { color: trailing[1]!.trim(), weight: Number(trailing[2]) };
  const leading = /^([\d.]+)%\s+(\S.*)$/.exec(trimmed);
  if (leading) return { color: leading[2]!.trim(), weight: Number(leading[1]) };
  return { color: trimmed };
};

/**
 * True only when `currentColor` contributes a non-zero weight to the effective
 * colour value without being blended against another opaque colour.
 */
export function effectiveUsesCurrentColor(effective: string): boolean {
  const trimmed = effective.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower === "currentcolor") return true;
  const mixStart = lower.indexOf("color-mix(");
  if (mixStart >= 0) {
    let depth = 1;
    let cursor = mixStart + 10;
    while (cursor < trimmed.length && depth > 0) {
      const ch = trimmed[cursor];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      cursor++;
    }
    if (depth !== 0) return false;
    const args = splitTopLevelCommas(trimmed.slice(mixStart + 10, cursor - 1));
    if (args.length !== 3) return false;
    const arm1 = parseMixArm(args[1]!);
    const arm2 = parseMixArm(args[2]!);
    let w1 = arm1.weight;
    let w2 = arm2.weight;
    if (w1 === undefined && w2 === undefined) {
      w1 = 50;
      w2 = 50;
    } else if (w1 === undefined) {
      w1 = 100 - w2!;
    } else if (w2 === undefined) {
      w2 = 100 - w1;
    }
    if (w1 === undefined || w2 === undefined) return false;
    if (w1 <= 0 && w2 <= 0) return false;
    const cc1 = w1 > 0 && effectiveUsesCurrentColor(arm1.color);
    const cc2 = w2 > 0 && effectiveUsesCurrentColor(arm2.color);
    if (!cc1 && !cc2) return false;
    if (cc1 && cc2) return true;
    const otherColor = cc1 ? arm2.color : arm1.color;
    const otherWeight = cc1 ? w2 : w1;
    return otherWeight <= 0 || isTransparentColor(otherColor);
  }
  const stripped = lower.replace(/"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|url\([^)]*\)/g, "");
  return /\bcurrentcolor\b/.test(stripped);
}

/** Parse top-level `var(--name[, fallback])` calls from a CSS value string. */
export function extractVarCalls(value: string): Array<{ name: string; fallback?: string }> {
  const calls: Array<{ name: string; fallback?: string }> = [];
  const lower = value.toLowerCase();
  let index = 0;
  while (index < value.length) {
    const start = lower.indexOf("var(", index);
    if (start < 0) break;
    let depth = 1;
    let cursor = start + 4;
    let comma = -1;
    while (cursor < value.length && depth > 0) {
      const ch = value[cursor];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === "," && depth === 1 && comma < 0) comma = cursor;
      cursor++;
    }
    if (depth !== 0) break;
    const end = cursor - 1;
    const name = (comma >= 0 ? value.slice(start + 4, comma) : value.slice(start + 4, end)).trim();
    const fallback = comma >= 0 ? value.slice(comma + 1, end).trim() : undefined;
    if (name.startsWith("--")) calls.push(fallback === undefined ? { name } : { name, fallback });
    index = cursor;
  }
  return calls;
}

const collectStyleDeclarations = (
  style: ProtocolCSSStyle | undefined,
  sourceNode: string,
  selector: string,
  origin: string,
  styleSheetId: string | undefined,
  sheets: ReadonlyMap<string, StyleSheetMeta>,
  targetProps: Map<string, RawDeclaration>,
  targetCustom: Map<string, RawDeclaration>,
  priority: number,
  priorities: Map<string, number>,
): void => {
  if (!style) return;
  const active = style.cssProperties.filter(prop => !prop.disabled && prop.parsedOk !== false);
  const assign = (
    map: Map<string, RawDeclaration>,
    key: string,
    prop: ProtocolCSSProperty,
    value: string,
  ) => {
    const score = priority + (prop.important ? 10 : 0);
    const prev = priorities.get(key) ?? -1;
    if (score < prev) return;
    priorities.set(key, score);
    map.set(key, {
      property: key,
      value,
      important: Boolean(prop.important),
      selector,
      origin,
      stylesheet: makeStylesheet(styleSheetId ?? style.styleSheetId, prop.range, sheets),
      sourceNode,
    });
  };
  for (const prop of active) {
    const trimmed = prop.value.trim();
    if (prop.name.startsWith("--")) {
      if (trimmed) assign(targetCustom, prop.name, prop, trimmed);
      continue;
    }
    if ((CASCADE_PROPERTIES as readonly string[]).includes(prop.name) && trimmed) {
      assign(targetProps, prop.name, prop, trimmed);
    }
  }
  // Pending-substitution longhands from a shorthand containing var(...) leave
  // the longhand value empty in CDP; fall back to the authored shorthand.
  for (const longhand of CASCADE_PROPERTIES) {
    const shorthands = SHORTHANDS_FOR[longhand];
    if (!shorthands) continue;
    const hasDirect = active.some(prop => prop.name === longhand && prop.value.trim() !== "");
    if (hasDirect) continue;
    for (const shorthand of shorthands) {
      const match = [...active].reverse().find(prop => prop.name === shorthand && prop.value.trim() !== "");
      if (match && /var\(/i.test(match.value)) {
        assign(targetProps, longhand, match, match.value.trim());
        break;
      }
    }
  }
};

export function collectOwnCascade(
  sourceNode: string,
  parent: string | null,
  matchedCSSRules: MatchedRules | undefined,
  inlineStyle: ProtocolCSSStyle | undefined,
  attributesStyle: ProtocolCSSStyle | undefined,
  sheets: ReadonlyMap<string, StyleSheetMeta>,
): RawNodeCascade {
  const props = new Map<string, RawDeclaration>();
  const custom = new Map<string, RawDeclaration>();
  const priorities = new Map<string, number>();

  // Priority order (non-important): attribute (1) < matched author rules (2) < inline (3).
  // Important adds +10: matched author !important (12) < inline !important (13).
  collectStyleDeclarations(attributesStyle, sourceNode, "attribute", "attribute", undefined, sheets, props, custom, 1, priorities);
  for (const { rule, matchingSelectors } of matchedCSSRules ?? []) {
    if (rule.origin === "user-agent") continue;
    const selector = matchingSelectors
      .map(index => rule.selectorList.selectors[index]?.text)
      .filter((text): text is string => Boolean(text))
      .join(", ");
    if (!selector) continue;
    collectStyleDeclarations(rule.style, sourceNode, selector, rule.origin, rule.styleSheetId, sheets, props, custom, 2, priorities);
  }
  collectStyleDeclarations(inlineStyle, sourceNode, "inline", "inline", undefined, sheets, props, custom, 3, priorities);

  return { parent, props, custom };
}

export function resolveCascadeGraph(nodes: ReadonlyMap<string, RawNodeCascade>): Map<string, CascadeMap> {
  const lookupCustom = (startId: string, name: string): RawDeclaration | undefined => {
    let cursor: string | null = startId;
    while (cursor !== null) {
      const entry = nodes.get(cursor);
      const found = entry?.custom.get(name);
      if (found) {
        const lower = found.value.toLowerCase();
        if (lower === "initial" || lower === "unset") return undefined;
        if (lower !== "inherit") return found;
      }
      cursor = entry?.parent ?? null;
    }
    return undefined;
  };

  const resolveVars = (
    evalNodeId: string,
    owner: RawDeclaration,
    value: string,
    visited: Set<string>,
    out: ResolvedCustomProperty[],
  ): string => {
    const lower = value.toLowerCase();
    let effective = "";
    let index = 0;
    while (index < value.length) {
      const start = lower.indexOf("var(", index);
      if (start < 0) {
        effective += value.slice(index);
        break;
      }
      effective += value.slice(index, start);
      let depth = 1;
      let cursor = start + 4;
      let comma = -1;
      while (cursor < value.length && depth > 0) {
        const ch = value[cursor];
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
        else if (ch === "," && depth === 1 && comma < 0) comma = cursor;
        cursor++;
      }
      if (depth !== 0) {
        effective += value.slice(start);
        break;
      }
      const end = cursor - 1;
      const name = (comma >= 0 ? value.slice(start + 4, comma) : value.slice(start + 4, end)).trim();
      const fallback = comma >= 0 ? value.slice(comma + 1, end).trim() : undefined;
      index = cursor;
      if (!name.startsWith("--") || visited.has(name)) continue;
      const found = lookupCustom(evalNodeId, name);
      if (found) {
        out.push({
          name,
          value: found.value,
          branch: "defined",
          sourceNode: found.sourceNode,
          selector: found.selector,
          origin: found.origin,
          stylesheet: found.stylesheet,
        });
        effective += resolveVars(found.sourceNode, found, found.value, new Set([...visited, name]), out);
      } else if (fallback !== undefined) {
        out.push({
          name,
          value: fallback,
          branch: "fallback",
          sourceNode: owner.sourceNode,
          selector: owner.selector,
          origin: owner.origin,
          stylesheet: owner.stylesheet,
        });
        effective += resolveVars(evalNodeId, owner, fallback, new Set([...visited, name]), out);
      } else {
        out.push({
          name,
          value: null,
          branch: "unresolved",
          sourceNode: owner.sourceNode,
          selector: owner.selector,
          origin: owner.origin,
          stylesheet: owner.stylesheet,
        });
      }
    }
    return effective;
  };

  const resolveProperty = (
    nodeId: string,
    property: string,
  ): { decl: Omit<CascadeDeclaration, "currentColor">; effective: string } | undefined => {
    let cursor: string | null = nodeId;
    let inherited = false;
    while (cursor !== null) {
      const entry = nodes.get(cursor);
      const found = entry?.props.get(property);
      if (found) {
        const lower = found.value.toLowerCase();
        if (lower === "inherit" || (lower === "unset" && INHERITED_PROPERTIES.has(property))) {
          cursor = entry?.parent ?? null;
          inherited = true;
          continue;
        }
        const customProperties: ResolvedCustomProperty[] = [];
        const effective = resolveVars(cursor, found, found.value, new Set(), customProperties);
        return {
          effective,
          decl: {
            property,
            value: found.value,
            ...(found.important ? { important: true } : {}),
            inherited,
            sourceNode: found.sourceNode,
            selector: found.selector,
            origin: found.origin,
            stylesheet: found.stylesheet,
            customProperties,
          },
        };
      }
      if (!INHERITED_PROPERTIES.has(property)) return undefined;
      cursor = entry?.parent ?? null;
      inherited = true;
    }
    return undefined;
  };

  const result = new Map<string, CascadeMap>();
  for (const nodeId of nodes.keys()) {
    const map: CascadeMap = {};
    const colorResolved = resolveProperty(nodeId, "color");
    if (colorResolved) map.color = colorResolved.decl;
    for (const property of CASCADE_PROPERTIES) {
      if (property === "color") continue;
      const resolved = resolveProperty(nodeId, property);
      if (!resolved) continue;
      const usesCurrentColor = effectiveUsesCurrentColor(resolved.effective);
      map[property] = usesCurrentColor && colorResolved ? { ...resolved.decl, currentColor: colorResolved.decl } : resolved.decl;
    }
    result.set(nodeId, map);
  }
  return result;
}

type SelectorEvidence = { selectors: string[]; svgPaint: Record<"fill" | "stroke", string[]> };
type AuthorEvidence = SelectorEvidence & {
  tag: string;
  id: string | null;
  className: string | null;
  cascade: CascadeMap;
  pseudos: Record<string, { present: boolean; selectors: string[]; rect?: Rect; cascade?: CascadeMap }>;
};

const authored = (matches: MatchedRules): SelectorEvidence => {
  const selectors = new Set<string>();
  const svgPaint = { fill: new Set<string>(), stroke: new Set<string>() };
  for (const { rule, matchingSelectors } of matches) {
    if (rule.origin === "user-agent") continue;
    for (const index of matchingSelectors) {
      const selector = rule.selectorList.selectors[index]?.text;
      if (selector) selectors.add(selector);
    }
    for (const property of rule.style.cssProperties) {
      const name = property.name;
      if ((name === "fill" || name === "stroke") && !property.disabled && property.parsedOk !== false) {
        svgPaint[name].add(property.value.trim().toLowerCase());
      }
    }
  }
  return { selectors: [...selectors], svgPaint: { fill: [...svgPaint.fill], stroke: [...svgPaint.stroke] } };
};

async function readSelectors(session: CDPSession, sheets: ReadonlyMap<string, StyleSheetMeta>): Promise<Record<string, AuthorEvidence>> {
  const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true }) as { root: ProtocolNode };
  const indexed: Array<{ id: string; parent: string | null; node: ProtocolNode }> = [];
  const visit = (parentNode: ProtocolNode, prefix?: string, parentId: string | null = null) => {
    const children = parentNode.children?.filter(child => child.nodeType === 1) ?? [];
    children.forEach((node, index) => {
      const id = prefix === undefined ? String(index) : `${prefix}/${index}`;
      indexed.push({ id, parent: parentId, node });
      visit(node, id, id);
      const shadow = node.shadowRoots?.find(entry => entry.shadowRootType === "open");
      if (shadow) visit(shadow, `${id}/shadow`, id);
    });
  };
  visit(root);
  const rawCascades = new Map<string, RawNodeCascade>();
  const proof: Record<string, AuthorEvidence> = {};
  for (let start = 0; start < indexed.length; start += 24) {
    await Promise.all(indexed.slice(start, start + 24).map(async ({ id, parent, node }) => {
      const matches = await session.send("CSS.getMatchedStylesForNode", { nodeId: node.nodeId }) as MatchedStyles;
      rawCascades.set(
        id,
        collectOwnCascade(id, parent, matches.matchedCSSRules, matches.inlineStyle, matches.attributesStyle, sheets),
      );
      const pseudos: AuthorEvidence["pseudos"] = {};
      for (const match of matches.pseudoElements ?? []) {
        const pseudoId = `${id}::${match.pseudoType}`;
        rawCascades.set(
          pseudoId,
          collectOwnCascade(pseudoId, id, match.matches, undefined, undefined, sheets),
        );
        pseudos[match.pseudoType] = { selectors: authored(match.matches).selectors, present: false };
      }
      await Promise.all((node.pseudoElements ?? []).map(async pseudo => {
        const response = await session.send("DOM.getBoxModel", { nodeId: pseudo.nodeId }).catch(() => undefined) as
          { model: { border: number[]; width: number; height: number } } | undefined;
        const model = response?.model;
        const rect = model && { x: model.border[0]!, y: model.border[1]!, width: model.width, height: model.height };
        pseudos[pseudo.pseudoType] = { selectors: pseudos[pseudo.pseudoType]?.selectors ?? [], present: true, rect };
      }));
      const attributes = new Map<string, string>();
      for (let i = 0; i < (node.attributes?.length ?? 0); i += 2) {
        attributes.set(node.attributes![i]!, node.attributes![i + 1]!);
      }
      proof[id] = {
        tag: node.localName, id: attributes.get("id") ?? null, className: attributes.get("class") ?? null,
        ...authored(matches.matchedCSSRules ?? []), cascade: {}, pseudos,
      };
    }));
  }
  const resolved = resolveCascadeGraph(rawCascades);
  for (const [id, entry] of Object.entries(proof)) {
    entry.cascade = resolved.get(id) ?? {};
    for (const [pseudoType, pseudo] of Object.entries(entry.pseudos)) {
      pseudo.cascade = resolved.get(`${id}::${pseudoType}`) ?? {};
    }
  }
  return proof;
}

export async function createSnapshotCapture(page: Page) {
  const session = await page.context().newCDPSession(page);
  const sheets = new Map<string, StyleSheetMeta>();
  session.on("CSS.styleSheetAdded", ({ header }: { header: { styleSheetId: string; origin: string; sourceURL?: string; isInline?: boolean } }) => {
    sheets.set(header.styleSheetId, {
      origin: header.origin,
      sourceURL: header.sourceURL || null,
      isInline: Boolean(header.isInline),
    });
  });
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  return async (fixture: Case) => {
    const evidence = await readSelectors(session, sheets);
    const snapshot = await page.evaluate(({ fixture, evidence }) => {
      const host = document.querySelector("#mount");
      if (!host) throw new Error("Missing fixture mount");
      const ids = new Map<Element, string>();
      const nodes: SnapshotNode[] = [];
      const resolvePart = (part: Pick<Part, "selector" | "document">): Element | null => {
        if (part.selector === ":root") return host;
        let scope: ParentNode = part.document ? document : host;
        let element: Element | null = null;
        for (const selector of part.selector.split(">>>")) {
          element = scope.querySelector(selector.trim());
          if (!element) return null;
          scope = element.shadowRoot ?? element;
        }
        return element;
      };
      const named = new Map<Element, Part[]>();
      for (const part of fixture.parts) {
        const element = resolvePart(part);
        if (element) named.set(element, [...(named.get(element) ?? []), part]);
      }
      const computed = (view: CSSStyleDeclaration): Record<string, string> =>
        Object.fromEntries(Array.from(view, property => [property, view.getPropertyValue(property)]));
      const alpha = (value: string): number => {
        if (!value || value === "transparent" || value === "none") return 0;
        const slash = /\/\s*([\d.]+)(%)?\s*\)$/.exec(value);
        if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
        const rgba = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/.exec(value);
        return rgba ? Number(rgba[1]) : 1;
      };
      const paint = (style: CSSStyleDeclaration, visible: boolean, opacity: number,
        width: number | null, height: number | null): Paint => {
        const drawn = visible && opacity > 0;
        const stroke = (width: string, type: string, colour: string) =>
          parseFloat(width) > 0 && !["none", "hidden"].includes(type) && alpha(colour) > 0;
        return {
          visible: drawn,
          opacity, width, height,
          background: drawn && alpha(style.backgroundColor) > 0,
          border: drawn ? ["top", "right", "bottom", "left"].filter(edge => stroke(
            style.getPropertyValue(`border-${edge}-width`), style.getPropertyValue(`border-${edge}-style`),
            style.getPropertyValue(`border-${edge}-color`),
          )) : [],
          outline: drawn && stroke(style.outlineWidth, style.outlineStyle, style.outlineColor),
        };
      };
      const visit = (element: Element, id: string, parent: string | null, ancestorDrawn: boolean, ancestorOpacity: number,
        inheritedSvg: readonly ("fill" | "stroke")[]) => {
        ids.set(element, id);
        const source = evidence[id];
        if (!source || source.tag !== element.localName || source.id !== element.getAttribute("id") ||
          source.className !== element.getAttribute("class")) {
          throw new Error(`The DOM changed while capturing selector evidence for ${id}`);
        }
        const parts = named.get(element) ?? [];
        const style = getComputedStyle(element);
        const { x, y, width, height } = element.getBoundingClientRect();
        const rect = { x, y, width, height };
        const box = width > 0 && height > 0;
        const drawn = ancestorDrawn && style.display !== "none";
        const visible = drawn && style.visibility === "visible";
        const opacity = ancestorOpacity * Number(style.opacity);
        const text = [...element.childNodes].filter(node => {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) return false;
          const range = document.createRange();
          range.selectNode(node);
          return Array.from(range.getClientRects()).some(box => box.width > 0 && box.height > 0);
        }).map(node => node.textContent ?? "").join(" ").trim();
        const nativeText = element instanceof HTMLTextAreaElement ||
          (element instanceof HTMLInputElement && /^(text|search|tel|email|url|number)$/.test(element.type))
          ? element.value : "";
        const svg = element.namespaceURI === "http://www.w3.org/2000/svg";
        const svgRoles = svg ? (["fill", "stroke"] as const).filter(property => {
          const inline = (element as SVGElement).style.getPropertyValue(property) || element.getAttribute(property);
          const declarations = [...source.svgPaint[property], ...(inline ? [inline.trim().toLowerCase()] : [])];
          return declarations.length ? declarations.every(value => value === "currentcolor") : inheritedSvg.includes(property);
        }) : [];
        const svgCurrentColor = svg && /^(path|circle|ellipse|line|polygon|polyline|rect|text|use)$/.test(element.localName)
          ? svgRoles.filter(property => visible && opacity > 0 && style.getPropertyValue(property) === style.color &&
            Number(style.getPropertyValue(`${property}-opacity`)) > 0 &&
            (property !== "stroke" || parseFloat(style.strokeWidth) > 0))
          : [];
        const pseudos = [...new Set([...Object.keys(source.pseudos), ...parts.flatMap(part => part.pseudo ? [part.pseudo.slice(2)] : [])])]
          .filter(pseudo => CSS.supports(`selector(::${pseudo})`)).sort().map(pseudo => {
            const css = `::${pseudo}`;
            const view = getComputedStyle(element, css);
            const receipt = source.pseudos[pseudo];
            const generated = receipt?.present || (pseudo === "placeholder" && element.matches(":placeholder-shown")) ||
              (pseudo === "backdrop" && element.matches(":modal, :popover-open, :fullscreen")) ||
              ((pseudo === "before" || pseudo === "after") && view.content !== "none" && view.content !== "normal");
            const rect = receipt?.rect ?? null;
            const size = (value: string) => value.endsWith("px") ? parseFloat(value) : null;
            const pseudoWidth = rect?.width ?? size(view.width);
            const pseudoHeight = rect?.height ?? size(view.height);
            const paints = Boolean(generated) && visible && view.display !== "none" && view.visibility === "visible" &&
              pseudoWidth !== 0 && pseudoHeight !== 0;
            return {
              id: `${id}${css}`, pseudo: css, rect, parts: parts.filter(part => part.pseudo === css).map(part => part.name),
              ownText: !paints ? "" : pseudo === "placeholder" ? element.getAttribute("placeholder") ?? ""
                : view.content.startsWith('"') ? view.content.slice(1, -1) : "",
              style: computed(view), selectors: receipt?.selectors ?? [],
              paint: paint(view, paints, opacity * Number(view.opacity), pseudoWidth, pseudoHeight),
              cascade: receipt?.cascade ?? {},
            };
          });
        nodes.push({
          id, parent, tag: element.localName, attributes: Object.fromEntries([...element.attributes].map(attribute => [attribute.name, attribute.value])),
          parts: parts.filter(part => !part.pseudo).map(part => part.name), rect,
          ownText: visible && opacity > 0 ? nativeText || text : "", svgCurrentColor,
          style: computed(style), selectors: source.selectors, paint: paint(style, visible && box, opacity, width, height),
          cascade: source.cascade, pseudos,
        });
        Array.from(element.children).forEach((child, index) => visit(child, `${id}/${index}`, id, drawn, opacity, svgRoles));
        Array.from(element.shadowRoot?.children ?? []).forEach((child, index) => visit(child, `${id}/shadow/${index}`, id, drawn, opacity, svgRoles));
      };
      Array.from(document.children).forEach((element, index) => visit(element, String(index), null, true, 1, []));
      if (nodes.length !== Object.keys(evidence).length) throw new Error("The DOM roster changed during snapshot capture");

      const state = fixture.state ?? "rest";
      const witnesses: SnapshotCase["proof"]["witnesses"] = [];
      const addWitness = (kind: SnapshotCase["proof"]["witnesses"][number]["kind"], part: Pick<Part, "selector" | "document">, node?: Element | null) => {
        const element = node === undefined ? resolvePart(part) : node;
        if (element) witnesses.push({ kind, node: ids.get(element) ?? null, selector: part.selector });
      };
      // The state driver verifies explicit probes before and after this held read.
      const probe = fixture.stateProbe;
      if (probe) {
        for (const part of [probe.target, probe.marker, probe.selectionMarker]) if (part) addWitness("driver", part);
      }
      // A case that declares its state selector records the fixture and native
      // witnesses even beside a driver probe: the binder needs both, on the same
      // node, to qualify invariant paint that a descendant inherits.
      const marker = fixture.parts.find(part => part.name === "verifiedState");
      if (marker) addWitness("fixture", marker);
      const target = fixture.focusTarget ? { selector: fixture.focusTarget, document: true } : fixture.parts[0];
      const node = target && resolvePart(target);
      const selector = {
        hover: ":hover", focus: ":focus-visible", "focus-visible": ":focus-visible",
        pressed: ":active", disabled: ':disabled, [aria-disabled="true"]', rest: ":not(:hover,:active,:focus-visible)", dragged: "",
      }[state];
      if (target && selector && node?.matches(selector)) addWitness(state === "rest" ? "rest" : "native", target, node);
      const heldNodes: HeldNodeProof[] = [];
      if (state !== "rest") {
        const nodeById = new Map(nodes.map(node => [node.id, node]));
        const stateChecks: Array<[string, (el: Element) => boolean]> = [
          [":hover", el => el.matches(":hover")],
          [":focus-visible", el => el.matches(":focus-visible")],
          [":active", el => el.matches(":active")],
          [":disabled", el => el.matches(':disabled, [aria-disabled="true"]')],
          [".mtrl-ripple-wave.active:not(.fade-out)", el => el.classList.contains("mtrl-ripple-wave") && el.classList.contains("active") && !el.classList.contains("fade-out")],
        ];
        // A portalled control can be the verified native interaction target.
        const enteredTarget = selector && node?.matches(selector) ? node : null;
        for (const [element, nodeId] of ids.entries()) {
          if (!host.contains(element) && !enteredTarget?.contains(element)) continue;
          const snapshotNode = nodeById.get(nodeId);
          if (!snapshotNode) continue;
          const matchedStateSelectors = stateChecks.filter(([, test]) => {
            try { return test(element); } catch { return false; }
          }).map(([label]) => label);
          const isRipple = element.classList.contains("mtrl-ripple-wave");
          const paintsLayer = snapshotNode.paint.background || snapshotNode.paint.outline || snapshotNode.paint.border.length > 0;
          if (matchedStateSelectors.length || isRipple) {
            heldNodes.push({
              node: nodeId,
              classes: [...element.classList],
              matchedStateSelectors,
              paintsLayer,
            });
          }
          for (const pseudo of snapshotNode.pseudos) {
            const pseudoPaintsLayer = pseudo.paint.background || pseudo.paint.outline || pseudo.paint.border.length > 0;
            if (matchedStateSelectors.length && pseudoPaintsLayer) {
              heldNodes.push({
                node: pseudo.id,
                classes: [...element.classList],
                matchedStateSelectors,
                paintsLayer: true,
              });
            }
          }
        }
      }
      const partIds = Object.fromEntries(fixture.parts.map(part => [part.name, null as string | null]));
      for (const node of nodes) {
        for (const name of node.parts) partIds[name] = node.id;
        for (const pseudo of node.pseudos) for (const name of pseudo.parts) partIds[name] = pseudo.id;
      }
      return {
        id: fixture.id, state,
        context: {
          scheme: fixture.scheme ?? "light", density: fixture.density ?? 0, zoom: fixture.zoom ?? 1,
          viewport: { width: innerWidth, height: innerHeight }, config: fixture.config ?? null, keys: fixture.keys ?? [],
        },
        proof: {
          status: witnesses.length ? "verified" : "unverified",
          witnesses,
          ...(state !== "rest" ? { held: { state, nodes: heldNodes } } : {}),
        },
        parts: partIds, nodes,
      } satisfies SnapshotCase;
    }, {
      fixture: {
        id: fixture.id, state: fixture.state, scheme: fixture.scheme, density: fixture.density, zoom: fixture.zoom,
        config: fixture.config, keys: fixture.keys, focusTarget: fixture.focusTarget, stateProbe: fixture.stateProbe, parts: fixture.parts,
      },
      evidence,
    });
    // Older fixture producers put declarations in config. Preserve their
    // mount data and expose the same declarations at the binder's case field.
    const { config } = fixture;
    const declaredGaps = fixture.declaredGaps ??
      (config && typeof config === "object" && "declaredGaps" in config ? config.declaredGaps : undefined);
    if (declaredGaps === undefined) return snapshot;
    if (!Array.isArray(declaredGaps) || declaredGaps.some(gap =>
      !gap || typeof gap.part !== "string" || !gap.part.trim() ||
      typeof gap.reason !== "string" || !gap.reason.trim() ||
      (gap.disposition !== "literal" && gap.disposition !== "fixture-gap"))) {
      throw new Error(`${fixture.id}: invalid declaredGaps`);
    }
    return { ...snapshot, declaredGaps } satisfies SnapshotCase;
  };
}
