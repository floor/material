import { parseColour } from "./matrix-colours";
import { cssProperty, type ProbeCase } from "./probe-bindings";
import { composedProbePart, probePartName, probePseudoParts } from "./probe-part-vocabulary";
import { sassWitnesses, type SassSidecar } from "./probe-sass-bindings";
import { snapshotCases, type ProbeSnapshot } from "./probe-snapshot-bindings";

type LiteralCss = {
  value: string;
  fallbackFor?: string;
  density?: { minimum: number; step: number; fallback: number };
};
export type LiteralSidecar = SassSidecar & {
  deliveries: Readonly<Record<string, {
    parts?: Readonly<Record<string, Readonly<Record<string, string>>>>;
    propertyParts?: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>>;
    literals?: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, readonly LiteralCss[]>>>>>>;
  }>>;
};

export type LiteralTarget = {
  token: string;
  case: string;
  fixturePart: string;
  grammarPart: string;
  property: string;
  state: ProbeCase["state"];
};

type LiteralReading = {
  element: string;
  property: string;
  value: string;
  selectors: readonly string[];
  source: "stock-control" | "authored-length";
};

export type LiteralResult = Omit<LiteralTarget, "state"> & { caseState: ProbeCase["state"] } & (
  { state: "read"; reading: LiteralReading } |
  { state: "review" | "fixture-gap"; reason: string; partSelectors?: readonly string[] }
);

type Node = ProbeSnapshot["cases"][number]["nodes"][number];

function literalLength(declaration: LiteralCss, style: Node["style"]): string | undefined {
  if (declaration.fallbackFor && style[declaration.fallbackFor]?.trim()) return;
  if (!declaration.density) return declaration.value;
  const { minimum, step, fallback } = declaration.density;
  const density = style["--mtrl-density"]?.trim();
  if (density && !/^-?\d+$/.test(density)) return;
  return `${Math.max(minimum, Number.parseFloat(declaration.value) + step * (density ? Number(density) : fallback))}px`;
}

function stockPaint(node: Node, property: string, value: string, nodes: readonly Node[]): boolean {
  // SVG tick paths use a round stroke on a horizontal or vertical line, so
  // their un-stroked bounding box can have one zero dimension.
  const descendantStroke = () => nodes.some(other => other.id.startsWith(`${node.id}/`) &&
    other.svgCurrentColor?.includes("stroke") && other.paint.opacity > 0 &&
    ((other.paint.width ?? 0) > 0 || (other.paint.height ?? 0) > 0) &&
    other.style.stroke === node.style.color);
  if (/^(?:font-family|font-size|font-weight|line-height|letter-spacing)$/.test(property)) return Boolean(node.ownText.trim());
  if (/^-?(?:\d+|\d*\.\d+)px$/.test(value)) return true;
  if (property === "box-shadow") return true;
  if (/^border-(?:top|bottom)-(?:left|right)-radius$/.test(property) && /^\d+(?:\.\d+)?%$/.test(value)) return true;
  if (property === "opacity") {
    return Boolean(node.paint.background || node.paint.border?.length || node.paint.outline || node.ownText.trim() || node.svgCurrentColor?.length || descendantStroke());
  }
  if (property === "background-color") return node.paint.background === true;
  if (property === "opacity") return Number(value) >= 0 && Number(value) <= 1 &&
    Boolean(node.paint.background || node.paint.border?.length || node.paint.outline || node.ownText.trim() || node.svgCurrentColor?.length);
  if (property === "fill" || property === "stroke") {
    if (!node.svgCurrentColor?.includes(property)) return false;
    try { return parseColour(value).opacity > 0; }
    catch { return false; }
  }
  if (property === "color" || property === "-webkit-text-fill-color") {
    if (!node.ownText.trim() && (property !== "color" || (!node.svgCurrentColor?.length && !descendantStroke()))) return false;
    try { return parseColour(value).opacity > 0; }
    catch { return false; }
  }
  if (property === "outline-color") return node.paint.outline === true;
  const edge = /^border-(top|right|bottom|left)-color$/.exec(property)?.[1];
  return !!edge && node.paint.border?.includes(edge) === true;
}

/** Read the reviewed coordinate from archived controls or an attested, probe-independent length. */
export function readProbeLiterals(
  snapshot: ProbeSnapshot, sidecar: LiteralSidecar, targets: readonly LiteralTarget[], servedSheet = "styles.css",
): LiteralResult[] {
  sassWitnesses(snapshot, sidecar, [servedSheet]);
  const delivery = sidecar.deliveries[servedSheet]!;
  const parts = Object.values(delivery.parts ?? {});
  const propertyParts = Object.values(delivery.propertyParts ?? {});
  const literals = Object.values(delivery.literals ?? {});
  const verified = new Map(snapshotCases(snapshot).filter(fixture => fixture.entered).map(fixture => [fixture.id, fixture.state]));
  const cases = new Map(snapshot.cases.map(fixture => [fixture.id, fixture]));

  return targets.map(({ state: caseState, ...target }): LiteralResult => {
    const coordinates = { ...target, caseState };
    const fallback = (state: "review" | "fixture-gap", reason: string, partSelectors?: readonly string[]): LiteralResult => ({
      ...coordinates, state, reason, ...(partSelectors && { partSelectors }),
    });
    const fixture = cases.get(target.case);
    if (!fixture || verified.get(target.case) !== caseState) return fallback("fixture-gap", "Case or requested state was not captured");

    const property = cssProperty(target.property);
    const named = fixture.nodes.flatMap(node => [
      ...(node.parts.includes(target.fixturePart) ? [node] : []),
      ...(node.pseudos ?? []).filter(pseudo => probePseudoParts(snapshot.component, node, pseudo).includes(target.fixturePart)),
    ]);
    if (named.length !== 1) return named.length === 0
      ? fallback("fixture-gap", "Fixture part was absent")
      : fallback("review", "Fixture part identifies multiple elements");
    let node = named[0]!;
    if (!node.paint.visible || node.paint.opacity <= 0 || !node.paint.width || !node.paint.height) {
      return fallback("review", "The captured part did not paint");
    }

    const partName = (part: string) => probePartName(part, snapshot.component);
    const grammarPart = partName(target.grammarPart);
    const matchingSelectors = (subject: Node, name: string) => subject.selectors.filter(selector => {
      const scoped = propertyParts.flatMap(index => index[selector]?.[property] ?? []);
      return scoped.length ? scoped.every(part => partName(part) === name) : parts.some(index =>
        Object.hasOwn(index, selector) && partName(index[selector]!) === name);
    });
    let selectors = matchingSelectors(node, grammarPart);
    const compound = composedProbePart(snapshot.component, grammarPart);
    if (!selectors.length && compound) {
      // The exact authored selectors identify the leaf and its owning slot.
      // DOM ancestry joins them when the stock leaf rule has no slot prefix.
      const leaf = matchingSelectors(node, compound.base).filter(selector => compound.childSelector.test(selector));
      const host = fixture.nodes.find(ancestor => node.id.startsWith(ancestor.id + "/") &&
        matchingSelectors(ancestor, compound.hostPart).includes(compound.hostSelector));
      if (leaf.length && host) selectors = [compound.hostSelector, ...leaf];
    }
    const snackbarControl = snapshot.component === "snackbar" && /^(action|icon)\.state-layer$/.exec(grammarPart)?.[1];
    if (!selectors.length && snackbarControl && ["background-color", "opacity"].includes(property)) {
      // The control owns the part name. The shared button pseudo or the held
      // ripple supplies independent selector evidence for the layer itself.
      const layer = matchingSelectors(node, "state-layer");
      const held = fixture.proof.held?.state === "pressed" && fixture.proof.held.nodes.some(wave =>
        wave.node === node.id && wave.paintsLayer &&
          wave.matchedStateSelectors.includes(".mtrl-ripple-wave.active:not(.fade-out)"));
      const path = node.id.endsWith("::before") ? node.id.slice(0, -"::before".length)
        : caseState === "pressed" && held ? node.parent : undefined;
      const ancestors = new Map(fixture.nodes.map(element => [element.id, element]));
      for (let control = path ? ancestors.get(path) : undefined; layer.length && control;
          control = held && control.parent ? ancestors.get(control.parent) : undefined) {
        const scope = matchingSelectors(control, snackbarControl);
        if (!scope.length) continue;
        selectors = [...scope, ...layer];
        break;
      }
    }
    if (snapshot.component === "snackbar" && grammarPart === "icon" && property === "fill" &&
        !node.svgCurrentColor?.includes("fill")) {
      // The named SVG hosts the glyph. The path supplies the painted fill,
      // and the cascade must link that fill to the authored close-control ink.
      const candidate = fixture.nodes.flatMap(glyph => {
        if (!glyph.id.startsWith(node.id + "/") || !glyph.paint.visible || !glyph.paint.width || !glyph.paint.height ||
            !glyph.svgCurrentColor?.includes("fill")) return [];
        const fill = glyph.cascade?.fill;
        const ink = glyph.cascade?.color;
        if (!fill || !ink?.inherited || fill.value.toLowerCase() !== "currentcolor" ||
            (fill.sourceNode !== node.id && fill.sourceNode !== glyph.id)) return [];
        const control = fixture.nodes.find(ancestor => ancestor.id === ink.sourceNode);
        if (!control || !node.id.startsWith(control.id + "/") ||
            glyph.style.fill !== glyph.style.color || glyph.style.color !== control.style.color) return [];
        const scope = matchingSelectors(control, "icon").filter(selector => selector === ink.selector);
        return scope.length ? [{ glyph, scope }] : [];
      });
      if (candidate.length === 1) {
        node = candidate[0]!.glyph;
        selectors = candidate[0]!.scope;
      }
    }
    if (!selectors.length) return fallback("review", "No delivered selector names the grammar part");
    const value = node.style[property]?.trim();
    if (!value) return fallback("review", "No computed value was captured for the property", selectors);
    if (snapshot.theme.kind === "control" && stockPaint(node, property, value, fixture.nodes)) {
      return { ...coordinates, state: "read", reading: { element: node.id, property, value, selectors, source: "stock-control" } };
    }

    const authored = selectors.filter(selector => literals.some(index => index[selector]?.[property]?.some(declaration =>
      literalLength(declaration, node.style) === value)));
    if (!authored.length) return fallback("review", "Needs a stock capture or an exact authored literal", selectors);
    return { ...coordinates, state: "read", reading: { element: node.id, property, value, selectors: authored, source: "authored-length" } };
  });
}
