import { parseColour } from "./matrix-colours";
import { cssProperty, type ProbeCase } from "./probe-bindings";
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
const partName = (part: string) => part.trim().toLowerCase().replace(/\s+/g, "-")
  .replace(/^label$/, "label-text").replace(/^supporting$/, "supporting-text");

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
    const named = fixture.nodes.flatMap(node => [node, ...(node.pseudos ?? [])])
      .filter(node => node.parts.includes(target.fixturePart));
    if (named.length !== 1) return named.length === 0
      ? fallback("fixture-gap", "Fixture part was absent")
      : fallback("review", "Fixture part identifies multiple elements");
    const node = named[0]!;
    if (!node.paint.visible || node.paint.opacity <= 0 || !node.paint.width || !node.paint.height) {
      return fallback("review", "The captured part did not paint");
    }

    const grammarPart = partName(target.grammarPart);
    const selectors = node.selectors.filter(selector => {
      const scoped = propertyParts.flatMap(index => index[selector]?.[property] ?? []);
      return scoped.length ? scoped.every(part => partName(part) === grammarPart) : parts.some(index =>
        Object.hasOwn(index, selector) && partName(index[selector]!) === grammarPart);
    });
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
