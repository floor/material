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
export type SnapshotPseudo = {
  id: string;
  pseudo: string;
  ownText: string;
  rect: Rect | null;
  parts: string[];
  style: Record<string, string>;
  selectors: string[];
  paint: Paint;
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
type MatchedRules = Array<{
  matchingSelectors: number[];
  rule: {
    origin: string;
    selectorList: { selectors: Array<{ text: string }> };
    style: { cssProperties: Array<{ name: string; value: string; disabled?: boolean; parsedOk?: boolean }> };
  };
}>;
type MatchedStyles = {
  matchedCSSRules?: MatchedRules;
  pseudoElements?: Array<{ pseudoType: string; matches: MatchedRules }>;
};
type SelectorEvidence = { selectors: string[]; svgPaint: Record<"fill" | "stroke", string[]> };
type AuthorEvidence = SelectorEvidence & { tag: string; id: string | null; className: string | null; pseudos: Record<string, { present: boolean; selectors: string[]; rect?: Rect }> };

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

async function readSelectors(session: CDPSession): Promise<Record<string, AuthorEvidence>> {
  const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true }) as { root: ProtocolNode };
  const indexed: Array<{ id: string; node: ProtocolNode }> = [];
  const visit = (parent: ProtocolNode, prefix?: string) => {
    const children = parent.children?.filter(child => child.nodeType === 1) ?? [];
    children.forEach((node, index) => {
      const id = prefix === undefined ? String(index) : `${prefix}/${index}`;
      indexed.push({ id, node });
      visit(node, id);
      const shadow = node.shadowRoots?.find(entry => entry.shadowRootType === "open");
      if (shadow) visit(shadow, `${id}/shadow`);
    });
  };
  visit(root);
  const proof: Record<string, AuthorEvidence> = {};
  for (let start = 0; start < indexed.length; start += 24) {
    await Promise.all(indexed.slice(start, start + 24).map(async ({ id, node }) => {
      const matches = await session.send("CSS.getMatchedStylesForNode", { nodeId: node.nodeId }) as MatchedStyles;
      const pseudos: AuthorEvidence["pseudos"] = {};
      for (const match of matches.pseudoElements ?? []) {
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
        ...authored(matches.matchedCSSRules ?? []), pseudos,
      };
    }));
  }
  return proof;
}

export async function createSnapshotCapture(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  return async (fixture: Case) => {
    const evidence = await readSelectors(session);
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
            };
          });
        nodes.push({
          id, parent, tag: element.localName, attributes: Object.fromEntries([...element.attributes].map(attribute => [attribute.name, attribute.value])),
          parts: parts.filter(part => !part.pseudo).map(part => part.name), rect,
          ownText: visible && opacity > 0 ? nativeText || text : "", svgCurrentColor,
          style: computed(style), selectors: source.selectors, paint: paint(style, visible && box, opacity, width, height), pseudos,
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
      } else {
        const marker = fixture.parts.find(part => part.name === "verifiedState");
        if (marker) addWitness("fixture", marker);
        const target = fixture.focusTarget ? { selector: fixture.focusTarget, document: true } : fixture.parts[0];
        const node = target && resolvePart(target);
        const selector = {
          hover: ":hover", focus: ":focus-visible", "focus-visible": ":focus-visible",
          pressed: ":active", disabled: ':disabled, [aria-disabled="true"]', rest: ":not(:hover,:active,:focus-visible)", dragged: "",
        }[state];
        if (target && selector && node?.matches(selector)) addWitness(state === "rest" ? "rest" : "native", target, node);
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
        proof: { status: witnesses.length ? "verified" : "unverified", witnesses },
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
