import { parseColour } from "./matrix-colours";
import type { CascadeMap, HeldNodeProof } from "./probe-snapshot";

type RoleKind = "colour" | "opacity" | "typography" | "shape" | "elevation";
type Channel = "css" | "rgb" | "alpha";
type State = "rest" | "hover" | "focus-visible" | "pressed" | "dragged" | "disabled";

export type ProbeRole = {
  id: string;
  kind: RoleKind;
  markers: readonly { value: string; property?: string; channel?: Channel; witnessRole?: string }[];
};

/** A resolver role and its part, property and context from the M3 token grammar. */
export type BindingTarget = {
  token: string;
  component: string;
  role?: string;
  part: string;
  property: string;
  alternateProperty?: string;
  fixtureCase?: string;
  state: State;
  context?: Readonly<Record<string, string>>;
};

export type ProbeElement = {
  id: string;
  parent?: string | null;
  partNames: readonly string[];
  /** Exact selectors observed to match this element or its pseudo-element in this case. */
  selectors: readonly string[];
  styles: Readonly<Record<string, string>>;
  box: { width: number; height: number };
  visible: boolean;
  ownText?: boolean;
  currentColourSvg?: readonly ("fill" | "stroke")[];
  cascade?: CascadeMap;
};

export type ProbeStateWitness = { kind: string; node: string | null; selector: string | null };

export type ProbeCase = {
  component: string;
  id: string;
  state: State;
  entered: boolean;
  stateWitnesses?: readonly ProbeStateWitness[];
  heldProof?: { state: State; nodes: readonly HeldNodeProof[] };
  context?: Readonly<Record<string, string>>;
  elements: readonly ProbeElement[];
};

export type SassWitness = {
  selector: string;
  part: string;
  property: string;
  role: string;
  channel?: Channel;
  /** The component property whose authored fallback this role is. */
  fallbackFor?: string;
};

export type SassPartWitness = { selector: string; part: string };

export type BinderInput = {
  roles: readonly ProbeRole[];
  allowedRoleCollisions?: readonly (readonly string[])[];
  cases: readonly ProbeCase[];
  sidecar: readonly SassWitness[];
  parts?: readonly SassPartWitness[];
  targets: readonly BindingTarget[];
};

export type BindingCandidate = {
  case: string;
  element: string;
  part: string;
  property: string;
  selectors: readonly string[];
  interaction?: Pick<ProbeStateWitness, "node" | "selector">;
  inheritance?: { ancestor: string; paintedElement: string; partSelector: string };
};

export type BindingResult = {
  token: string;
  state: "bound" | "review" | "fixture-gap" | "literal";
  reason: string;
  candidates: readonly BindingCandidate[];
};

export function cssProperty(name: string): string {
  const kebab = name.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
  return kebab.startsWith("webkit-") ? "-" + kebab : kebab;
}
const partName = (name: string) => name.trim().toLowerCase().replace(/[\s_]+/g, "-")
  .replace(/(^|\.)label-text(?=\.|$)/g, "$1label");

const propertyValue = (styles: ProbeElement["styles"], property: string) =>
  styles[property] ?? styles[property.replace(/^-webkit-/, "webkit-").replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())];

function colour(value: string) {
  if (value === "transparent") return { hex: "#000000", opacity: 0 };
  try { return parseColour(value); }
  catch { return undefined; }
}

function readValue(raw: string, channel: Channel): string | undefined {
  const value = raw.trim();
  if (channel === "css") return value;
  if (channel === "alpha" && /^(?:0|1|0?\.\d+)$/.test(value)) return String(Number(value));
  const parsed = colour(value);
  return parsed && (channel === "rgb" ? parsed.hex : String(parsed.opacity));
}

function visibleLine(element: ProbeElement, prefix: string): boolean {
  const width = Number.parseFloat(propertyValue(element.styles, `${prefix}-width`) ?? "");
  const style = propertyValue(element.styles, `${prefix}-style`);
  return width > 0 && !!style && style !== "none" && style !== "hidden";
}

function painted(element: ProbeElement, property: string, kind: RoleKind, raw: string, part: string): boolean {
  if (!element.visible || !(element.box.width > 0 && element.box.height > 0)) return false;
  const opacity = propertyValue(element.styles, "opacity");
  if (opacity !== undefined && Number(opacity) === 0) return false;
  const svgPaints = (element.currentColourSvg?.length ?? 0) > 0;
  if (kind === "typography") return element.ownText === true;
  if (property === "color" || property === "-webkit-text-fill-color") {
    const paint = colour(raw);
    if (!paint || paint.opacity <= 0) return false;
    if (property === "-webkit-text-fill-color") return element.ownText === true;
    if (/(?:^|\.)icon$/.test(part)) return svgPaints;
    const textFill = propertyValue(element.styles, "-webkit-text-fill-color");
    const fill = textFill && colour(textFill);
    const textPaints = element.ownText === true && (!fill || (fill.hex === paint.hex && fill.opacity === paint.opacity));
    if (/(?:^|\.)label$/.test(part)) return textPaints;
    return textPaints || svgPaints;
  }
  if (property === "fill" || property === "stroke") {
    return element.currentColourSvg?.includes(property) === true && (colour(raw)?.opacity ?? 0) > 0;
  }
  if (/^(?:border-(?:top|right|bottom|left)|outline)-color$/.test(property)) {
    return visibleLine(element, property.slice(0, -"-color".length)) && (colour(raw)?.opacity ?? 0) > 0;
  }
  if (property === "background-color") return (colour(raw)?.opacity ?? 0) > 0;
  if (kind === "elevation") return raw !== "none";
  if (kind === "shape") {
    const background = propertyValue(element.styles, "background-color");
    return (background !== undefined && (colour(background)?.opacity ?? 0) > 0) ||
      ["border-top", "border-right", "border-bottom", "border-left"].some(prefix => visibleLine(element, prefix));
  }
  if (kind === "opacity" && property === "opacity") {
    const background = propertyValue(element.styles, "background-color");
    return (background !== undefined && (colour(background)?.opacity ?? 0) > 0) ||
      element.ownText === true || svgPaints;
  }
  return false;
}

function cssDefault(value: string, property: string, channel: Channel): boolean {
  if (channel === "rgb") return value === "#000000";
  if (channel === "alpha") return value === "0" || value === "1";
  if (/^(?:none|normal|transparent|initial|unset|auto)$/i.test(value)) return true;
  if (/^0(?:px|%)?$/.test(value)) return true;
  return (property === "opacity" && value === "1") ||
    (property === "font-weight" && value === "400") || (property === "font-size" && value === "16px");
}

function validateRoles(input: BinderInput): Map<string, ProbeRole> {
  const index = new Map<string, ProbeRole>();
  const signatures = new Map<string, ProbeRole[]>();
  const keyOf = (values: readonly string[]) => JSON.stringify([...values].sort());
  const allowed = new Set((input.allowedRoleCollisions ?? []).map(keyOf));
  for (const role of input.roles) {
    if (!role.markers.length || index.has(role.id)) throw new Error(`Invalid or repeated probe role: ${role.id}`);
    const keys = role.markers.map(marker => {
      const property = cssProperty(marker.property ?? "");
      const channel = marker.channel ?? "css";
      const value = readValue(marker.value, channel);
      if (!value || cssDefault(value, property, channel)) throw new Error(`Default or invalid probe value for ${role.id}: ${marker.value}`);
      return JSON.stringify([property, channel, value]);
    });
    const signature = JSON.stringify([role.kind, keyOf(keys)]);
    const sharing = signatures.get(signature) ?? [];
    sharing.push(role);
    signatures.set(signature, sharing);
    index.set(role.id, role);
  }
  for (const sharing of signatures.values()) {
    if (sharing.length < 2) continue;
    const completeTuples = sharing.every(role => role.kind === "typography" && role.markers.length > 1 &&
      role.markers.every(marker => marker.witnessRole?.startsWith(role.id + ".")));
    if (!completeTuples || !allowed.delete(keyOf(sharing.map(role => role.id)))) {
      throw new Error(`Probe value collision for ${sharing.map(role => role.id).join(", ")}`);
    }
  }
  if (allowed.size) throw new Error("Declared probe collision does not match the runtime tuples");
  return index;
}

function witnessIndex(sidecar: readonly SassWitness[]) {
  const result = new Map<string, SassWitness[]>();
  for (const row of sidecar) {
    const current = result.get(row.selector) ?? [];
    current.push(row);
    result.set(row.selector, current);
  }
  return result;
}

function evidenceFor(element: ProbeElement, sidecar: ReadonlyMap<string, SassWitness[]>): SassWitness[] {
  return element.selectors.flatMap(selector => sidecar.get(selector) ?? []);
}

/**
 * A fallback witness counts only where the captured cascade took that branch:
 * a container that defines the component property paints its own role, not the
 * authored fallback.
 */
function witnessedFallback(element: ProbeElement, row: SassWitness): boolean {
  if (!row.fallbackFor) return true;
  const declaration = element.cascade?.[cssProperty(row.property)];
  if (!declaration) return false;
  return selectorSet(declaration.selector).has(row.selector) &&
    declaration.customProperties.some(property => property.name === row.fallbackFor && property.branch === "fallback");
}

const interactionSelectors: Record<Exclude<State, "rest">, RegExp> = {
  hover: /(?::hover|--hover(?:ed)?)(?![\w-])/,
  "focus-visible": /(?::focus(?:-visible|-within)?|--focused)(?![\w-])/,
  pressed: /(?::active|--(?:active|pressed))(?![\w-])/,
  dragged: /--dragged(?![\w-])/,
  disabled: /(?::disabled|--disabled)(?![\w-])/,
};

function witnessesForState(selector: string, state: State): boolean {
  if (state === "rest") return true;
  // A negative guard such as :not(.control--disabled) supplies no positive state evidence.
  const positive = selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, "");
  return interactionSelectors[state].test(positive);
}

const inheritedPartAliases: Readonly<Record<string, readonly string[]>> = {
  label: ["label", "label-text", "text"],
  "supporting-text": ["supporting-text", "supporting", "helper"],
};

function indexedParts(parts: readonly SassPartWitness[] | undefined) {
  if (!parts) return;
  const index = new Map<string, Set<string>>();
  for (const { selector, part } of parts) {
    const seen = index.get(selector) ?? new Set<string>();
    seen.add(partName(part));
    index.set(selector, seen);
  }
  return index;
}

function inheritedPartSelector(
  element: ProbeElement,
  part: string,
  state: State,
  parts: ReturnType<typeof indexedParts>,
): string | undefined {
  if (!element.partNames.length) return;
  const aliases = inheritedPartAliases[part] ?? [part];
  return element.selectors.find(selector => {
    if (!witnessesForState(selector, state)) return false;
    if (parts) {
      const witnesses = parts.get(selector);
      return witnesses?.size === 1 && witnesses.has(part);
    }
    const suffix = /\.[\w-]+__([\w-]+)(?:\s+(?:>\s*)?svg)?$/.exec(selector)?.[1];
    return !!suffix && aliases.includes(suffix);
  });
}

function sameColour(element: ProbeElement, value: NonNullable<ReturnType<typeof colour>>): boolean {
  const raw = propertyValue(element.styles, "color");
  const actual = raw && colour(raw);
  return !!actual && actual.hex === value.hex && actual.opacity === value.opacity;
}

function indexedElements(fixture: ProbeCase) {
  const nodes = new Map(fixture.elements.map(element => [element.id, element]));
  const children = new Map<string, ProbeElement[]>();
  for (const element of fixture.elements) {
    if (!element.parent) continue;
    const siblings = children.get(element.parent) ?? [];
    siblings.push(element);
    children.set(element.parent, siblings);
  }
  return { nodes, children };
}

function stateWitnessOnPath(fixture: ProbeCase, element: ProbeElement, nodes: ReadonlyMap<string, ProbeElement>) {
  const witnesses = fixture.stateWitnesses;
  if (fixture.state === "rest" || fixture.state === "disabled" || !witnesses?.length) return;
  const within = (start: string, root: string) => {
    for (let node = nodes.get(start); node; node = nodes.get(node.parent ?? "")) {
      if (node.id === root) return true;
    }
    return false;
  };
  return witnesses.find(({ kind, node, selector }) =>
    kind === "fixture" && !!node && !!selector && witnessesForState(selector, fixture.state) &&
    witnesses.some(witness => witness.kind === "native" && witness.node === node) &&
    within(element.id, node));
}

function paintWitnesses(declarations: readonly SassWitness[], state: State, interaction?: ProbeStateWitness) {
  const qualified = declarations.filter(row => witnessesForState(row.selector, state));
  if (qualified.length || !interaction) return { declarations: qualified };
  const { node, selector } = interaction;
  return { declarations, interaction: { node, selector } };
}

function inheritedSvgPaint(
  element: ProbeElement,
  value: NonNullable<ReturnType<typeof colour>>,
  children: ReadonlyMap<string, ProbeElement[]>,
): string | undefined {
  const pending = [...children.get(element.id) ?? []];
  for (let i = 0; i < pending.length; i++) {
    const node = pending[i]!;
    if (!node.visible || !sameColour(node, value)) continue;
    if (node.currentColourSvg?.length && node.box.width > 0 && node.box.height > 0) return node.id;
    pending.push(...children.get(node.id) ?? []);
  }
}

const selectorSet = (selector: string): Set<string> =>
  new Set(selector.split(", ").map(part => part.trim()).filter(Boolean));

function heldSelectorMatchesState(
  entry: HeldNodeProof,
  selector: string,
  state: Exclude<State, "rest">,
  pathInteraction?: ProbeStateWitness,
): boolean {
  if (state === "pressed" && selector === ".mtrl-ripple-wave.active:not(.fade-out)") {
    return Boolean(pathInteraction) &&
      entry.classes.includes("mtrl-ripple-wave") &&
      entry.classes.includes("active") &&
      !entry.classes.includes("fade-out");
  }
  return witnessesForState(selector, state);
}

function heldWitnessFor(
  fixture: ProbeCase,
  nodeId: string,
  state: State,
  requireLayer = false,
  pathInteraction?: ProbeStateWitness,
): ProbeStateWitness | undefined {
  if (state === "rest" || fixture.heldProof?.state !== state) return undefined;
  const entry = fixture.heldProof.nodes.find(node =>
    node.node === nodeId &&
    (!requireLayer || node.paintsLayer) &&
    node.matchedStateSelectors.some(selector => heldSelectorMatchesState(node, selector, state, pathInteraction)));
  const selector = entry?.matchedStateSelectors.find(candidate => heldSelectorMatchesState(entry, candidate, state, pathInteraction));
  return entry && selector ? { kind: "held", node: entry.node, selector } : undefined;
}

function inheritedColourCandidate(
  fixture: ProbeCase,
  element: ProbeElement,
  target: BindingTarget,
  role: ProbeRole,
  partSelector: string,
  dom: ReturnType<typeof indexedElements>,
  sidecar: ReadonlyMap<string, SassWitness[]>,
  interaction?: ProbeStateWitness,
): BindingCandidate | undefined {
  const marker = role.markers[0];
  const raw = propertyValue(element.styles, "color");
  const value = raw && colour(raw);
  if (!element.parent || !element.visible || !(element.box.width > 0 && element.box.height > 0) ||
      role.kind !== "colour" || role.markers.length !== 1 || marker?.channel !== "rgb" ||
      !value || value.opacity <= 0 || readValue(marker.value, "rgb") !== value.hex || cssDefault(value.hex, "color", "rgb")) return;
  const part = partName(target.part);
  const paintedElement = painted(element, "color", "colour", raw, part) ? element.id
    : /(?:^|[.-])icon$/.test(part) ? inheritedSvgPaint(element, value, dom.children) : undefined;
  if (!paintedElement) return;
  const colourDeclarations = (node: ProbeElement) => evidenceFor(node, sidecar).filter(row =>
    cssProperty(row.property) === "color" && (row.channel === undefined || row.channel === "rgb") &&
    witnessedFallback(node, row));
  const cascadeColor = element.cascade?.color;
  if (cascadeColor && !cascadeColor.inherited) return;
  if (!cascadeColor && colourDeclarations(element).length) return;
  if (cascadeColor?.inherited) {
    const ancestor = dom.nodes.get(cascadeColor.sourceNode);
    if (!ancestor || !sameColour(ancestor, value)) return;
    const winners = selectorSet(cascadeColor.selector);
    const declarations = colourDeclarations(ancestor).filter(row => winners.has(row.selector));
    if (!declarations.length) return;
    const held = heldWitnessFor(fixture, ancestor.id, target.state);
    const sourceInteraction = interaction?.node === ancestor.id ? interaction : held;
    if (!witnessesForState(partSelector, target.state) && !interaction && !held) return;
    const scoped = paintWitnesses(declarations, target.state, sourceInteraction);
    if (!scoped.declarations.length || scoped.declarations.some(row => row.role !== role.id)) return;
    return {
      ...asCandidate(fixture, element, "color", [partSelector, ...scoped.declarations.map(row => row.selector)], part),
      ...(scoped.interaction && { interaction: scoped.interaction }),
      inheritance: { ancestor: ancestor.id, paintedElement, partSelector },
    };
  }
  for (let ancestor = dom.nodes.get(element.parent); ancestor; ancestor = dom.nodes.get(ancestor.parent ?? "")) {
    if (!sameColour(ancestor, value)) return;
    const declarations = colourDeclarations(ancestor);
    if (!declarations.length) continue;
    const held = heldWitnessFor(fixture, ancestor.id, target.state);
    const sourceInteraction = interaction?.node === ancestor.id ? interaction : held;
    // A verified interaction or a held receipt on the chain can qualify the
    // child part, while an unqualified paint declaration still needs a witness
    // on its exact source.
    if (!witnessesForState(partSelector, target.state) && !interaction && !held) return;
    const scoped = paintWitnesses(declarations, target.state, sourceInteraction);
    if (!scoped.declarations.length || scoped.declarations.some(row => row.role !== role.id)) return;
    return {
      ...asCandidate(fixture, element, "color", [partSelector, ...scoped.declarations.map(row => row.selector)], part),
      ...(scoped.interaction && { interaction: scoped.interaction }),
      inheritance: { ancestor: ancestor.id, paintedElement, partSelector },
    };
  }
}

export function matchesProbeContext(fixture: ProbeCase, target: BindingTarget): boolean {
  return (!target.fixtureCase || fixture.id === target.fixtureCase) &&
    fixture.state === target.state && fixture.context?.toggle === target.context?.toggle &&
    fixture.context?.scope === target.context?.scope && Object.entries(target.context ?? {}).every(([key, value]) => fixture.context?.[key] === value);
}

function asCandidate(fixture: ProbeCase, element: ProbeElement, property: string, selectors: string[], part: string): BindingCandidate {
  return { case: fixture.id, element: element.id, part, property, selectors: [...new Set(selectors)].sort() };
}

function ranked(candidates: BindingCandidate[]): BindingCandidate[] {
  return candidates.sort((a, b) => a.part.localeCompare(b.part) || a.case.localeCompare(b.case) || a.element.localeCompare(b.element));
}

export function bindProbeTokens(input: BinderInput): BindingResult[] {
  const roles = validateRoles(input);
  const sidecar = witnessIndex(input.sidecar);
  const parts = indexedParts(input.parts);
  const casesByComponent = new Map<string, ProbeCase[]>();
  const domByCase = new Map<ProbeCase, ReturnType<typeof indexedElements>>();
  for (const fixture of input.cases) {
    const cases = casesByComponent.get(fixture.component) ?? [];
    cases.push(fixture);
    casesByComponent.set(fixture.component, cases);
    domByCase.set(fixture, indexedElements(fixture));
  }

  return input.targets.map(target => {
    const result = (state: BindingResult["state"], reason: string, candidates: BindingCandidate[] = []): BindingResult =>
      ({ token: target.token, state, reason, candidates: ranked(candidates) });
    const cases = casesByComponent.get(target.component)?.filter(fixture => matchesProbeContext(fixture, target) && fixture.entered) ?? [];
    if (!cases.length) return result("fixture-gap", "No matching case with verified state");
    const grammarPart = partName(target.part);
    const properties = [target.property, target.alternateProperty].filter(name => name !== undefined).map(cssProperty);
    const role = target.role ? roles.get(target.role) : undefined;
    const matches: BindingCandidate[] = [];
    const roleOnly: BindingCandidate[] = [];
    let namedPart = false;

    for (const fixture of cases) {
      const dom = domByCase.get(fixture)!;
      for (const element of fixture.elements) {
        const interaction = stateWitnessOnPath(fixture, element, dom.nodes);
        const evidence = evidenceFor(element, sidecar).filter(row => partName(row.part) === grammarPart);
        const partSelector = properties.includes("color") ? inheritedPartSelector(element, grammarPart, "rest", parts) : undefined;
        const namesPart = element.partNames.some(name => partName(name) === grammarPart) || evidence.length > 0 || !!partSelector;
        namedPart ||= namesPart;
        if (!role) continue;
        for (const property of properties) {
          if (!role.markers.some(marker => cssProperty(marker.property ?? property) === property)) continue;
          const selectors: string[] = [];
          let witnessed = true;
          let interactionUsed: BindingCandidate["interaction"];
          const roleMatches = role.markers.every(marker => {
            const key = cssProperty(marker.property ?? property);
            const channel = marker.channel ?? "css";
            const expected = readValue(marker.value, channel);
            const actual = propertyValue(element.styles, key);
            if (!expected || cssDefault(expected, key, channel) || actual === undefined ||
              !painted(element, key, role.kind, actual, grammarPart) || readValue(actual, channel) !== expected) return false;
            let propertyEvidence = evidence.filter(row => cssProperty(row.property) === key &&
              (row.channel === undefined || row.channel === channel || (key === "opacity" && channel === "alpha" && row.channel === "css")) &&
              witnessedFallback(element, row));
            const cascadeDecl = element.cascade?.[key];
            if (cascadeDecl && !cascadeDecl.inherited) {
              const winners = selectorSet(cascadeDecl.selector);
              propertyEvidence = propertyEvidence.filter(row => winners.has(row.selector));
            }
            const ownHeld = heldWitnessFor(fixture, element.id, target.state, key === "background-color" || key === "opacity", interaction);
            let paint = paintWitnesses(
              propertyEvidence,
              target.state,
              interaction?.node === element.id ? interaction : ownHeld,
            );
            if (!paint.declarations.length && namesPart && channel === "rgb" && cascadeDecl?.currentColor) {
              const cc = cascadeDecl.currentColor;
              const sourceNode = dom.nodes.get(cc.sourceNode);
              const parsedActual = colour(actual);
              if (sourceNode && parsedActual && sameColour(sourceNode, parsedActual)) {
                const ccWinners = selectorSet(cc.selector);
                const ccEvidence = evidenceFor(sourceNode, sidecar).filter(row =>
                  cssProperty(row.property) === "color" &&
                  (row.channel === undefined || row.channel === "rgb") &&
                  ccWinners.has(row.selector) && witnessedFallback(sourceNode, row));
                const ccInteraction = ownHeld ?? (interaction?.node === sourceNode.id ? interaction : heldWitnessFor(fixture, sourceNode.id, target.state));
                paint = paintWitnesses(ccEvidence, target.state, ccInteraction);
              }
            }
            interactionUsed ??= paint.interaction;
            const declarations = paint.declarations;
            const reference = marker.witnessRole ?? role.id;
            const witnesses = declarations.filter(row => row.role === reference);
            // Qualified tuple members and interaction declarations must agree on the authored role.
            witnessed &&= witnesses.length > 0 &&
              ((target.state === "rest" && !marker.witnessRole) || declarations.every(row => row.role === reference));
            selectors.push(...witnesses.map(row => row.selector));
            return true;
          });
          const scopedPart = property === "color" && partSelector &&
            (inheritedPartSelector(element, grammarPart, target.state, parts) ?? partSelector);
          if ((!roleMatches || !witnessed) && scopedPart) {
            const inherited = inheritedColourCandidate(fixture, element, target, role, scopedPart, dom, sidecar, interaction);
            if (inherited) {
              matches.push(inherited);
              continue;
            }
          }
          if (!roleMatches) continue;
          const ownName = element.partNames.find(name => partName(name) === grammarPart);
          if (witnessed) matches.push({
            ...asCandidate(fixture, element, property, selectors, ownName ?? evidence[0]!.part),
            ...(interactionUsed && { interaction: interactionUsed }),
          });
          else roleOnly.push(asCandidate(fixture, element, property, [], element.partNames[0] ?? element.id));
        }
      }
    }

    if (!namedPart) return result("fixture-gap", "The grammar part is absent", roleOnly);
    if (!role) return result("literal", "No probe role is available");
    if (matches.length === 1) return result("bound", "Exact role value and matching Sass selector", matches);
    if (matches.length > 1) return result("review", "Multiple painted parts have both witnesses", matches);
    if (roleOnly.length) return result("review", "Role value matched without the grammar-part Sass witness", roleOnly);
    return result("literal", "No painted probe role matches on the grammar part");
  });
}

/** Rotate distinct roles within each component and kind. Single-role groups are not a control. */
export function permuteProbeRoles(input: BinderInput): BindingTarget[] {
  const kinds = new Map(input.roles.map(role => [role.id, role.kind]));
  const groups = new Map<string, Set<string>>();
  const groupOf = (target: BindingTarget) => JSON.stringify([target.component, kinds.get(target.role ?? "")]);
  for (const target of input.targets) {
    if (!target.role || !kinds.has(target.role)) continue;
    const group = groupOf(target);
    const roles = groups.get(group) ?? new Set<string>();
    roles.add(target.role);
    groups.set(group, roles);
  }
  const rotations = new Map([...groups].map(([group, roles]) => {
    const sorted = [...roles].sort();
    return [group, new Map(sorted.map((role, i) => [role, sorted[(i + 1) % sorted.length]!]))];
  }));
  return input.targets.flatMap(target => {
    const replacement = rotations.get(groupOf(target))?.get(target.role ?? "");
    return replacement && replacement !== target.role ? [{ ...target, role: replacement }] : [];
  });
}

/** Remove the named part without touching other elements painting the same role. */
export function removeProbePart(input: BinderInput, component: string, part: string): ProbeCase[] {
  const index = witnessIndex(input.sidecar);
  const parts = indexedParts(input.parts);
  const removed = partName(part);
  return input.cases.map(fixture => fixture.component !== component ? fixture : ({
    ...fixture,
    elements: fixture.elements.filter(element =>
      !element.partNames.some(name => partName(name) === removed) &&
      !inheritedPartSelector(element, removed, "rest", parts) &&
      !evidenceFor(element, index).some(row => partName(row.part) === removed)),
  }));
}
