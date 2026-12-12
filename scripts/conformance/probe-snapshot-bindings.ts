import { probePseudoParts } from "./probe-part-vocabulary";
import { tokenSizeFor } from "./token-generator";
import type { ProbeCase, ProbeElement, ProbeStateWitness } from "./probe-bindings";
import type { CascadeMap, HeldNodeProof } from "./probe-snapshot";

type Paint = {
  visible: boolean;
  opacity: number;
  width: number | null;
  height: number | null;
  background?: boolean;
  border?: readonly string[];
  outline?: boolean;
};
type PaintedNode = {
  id: string;
  parent?: string | null;
  parts: readonly string[];
  selectors: readonly string[];
  style: Readonly<Record<string, string>>;
  paint: Paint;
  ownText: string;
  svgCurrentColor?: readonly ("fill" | "stroke")[];
  cascade?: CascadeMap;
};

export type ProbeStylesheet = { file: string; sha256: string };
export type ProbeThemeEvidence = {
  kind: "control" | "probe";
  colour?: { sha256: string; hexByRole: Readonly<Record<string, string>> };
  shape?: { sha256: string; valueByRole: Readonly<Record<string, string>> };
  source: string | null;
  css: readonly ProbeStylesheet[];
};

export type DeclaredProbeGap = {
  part: string;
  reason: string;
  disposition: "literal" | "fixture-gap";
};

export type ProbeSnapshot = {
  schema: 1;
  component: string;
  engine: "chromium";
  theme: ProbeThemeEvidence;
  caseCount: number;
  complete: boolean;
  exit: number;
  cases: readonly {
    id: string;
    state: ProbeCase["state"] | "focus";
    proof: {
      status: "verified" | "unverified";
      witnesses?: readonly ProbeStateWitness[];
      held?: { state: ProbeCase["state"] | "focus"; nodes: readonly HeldNodeProof[] };
    };
    context: Readonly<Record<string, unknown>>;
    declaredGaps?: readonly DeclaredProbeGap[];
    captureGap?: { part: string; status: "declared gap"; reason: string };
    nodes: readonly (PaintedNode & { pseudos?: readonly PaintedNode[] })[];
  }[];
};

function toProbeElement(node: PaintedNode, parentOverride?: string | null, partNames = node.parts): ProbeElement {
  return {
    id: node.id,
    parent: parentOverride !== undefined ? parentOverride : node.parent,
    partNames,
    selectors: node.selectors,
    styles: node.style,
    box: { width: node.paint.width ?? 0, height: node.paint.height ?? 0 },
    visible: node.paint.visible && node.paint.opacity > 0,
    ownText: node.ownText.trim().length > 0,
    currentColourSvg: node.svgCurrentColor,
    ...(node.cascade && { cascade: node.cascade }),
  };
}

type FixtureContext = ProbeSnapshot["cases"][number]["context"];

function configuredContext({ config }: FixtureContext): Record<string, string> {
  const values = config && typeof config === "object" ? config as Record<string, unknown> : {};
  const context: Record<string, string> = {};
  for (const key of ["variant", "size", "group", "scope", "orientation", "emphasis", "partGroup"]) {
    if (typeof values[key] === "string") context[key] = values[key];
  }
  if (context.size) context.size = tokenSizeFor(context.size);
  if (values.toggle === true && typeof values.selected === "boolean") {
    context.toggle = values.selected ? "selected" : "unselected";
  }
  if (!context.scope && values.popup === true) context.scope = "popup";
  if (!context.scope && values.error === true) context.scope = "error";
  if (!context.scope && values.scrolled === true) context.scope = "on-scroll";
  if (!context.group && (values.shape === "round" || values.shape === "square")) context.group = values.shape;
  return context;
}

/** The state proof and Sass selector observations are preserved independently of named parts. */
export function snapshotCases(
  snapshot: ProbeSnapshot,
  contextFor: (fixture: ProbeSnapshot["cases"][number]) => ProbeCase["context"] = fixture => configuredContext(fixture.context),
): ProbeCase[] {
  if (snapshot.schema !== 1 || snapshot.engine !== "chromium" || !snapshot.complete || snapshot.exit !== 0 ||
      snapshot.caseCount === 0 || snapshot.caseCount !== snapshot.cases.length) {
    throw new Error(`Incomplete or unsupported probe snapshot for ${snapshot.component}`);
  }
  return snapshot.cases.map(fixture => ({
    component: snapshot.component,
    id: fixture.id,
    state: fixture.state === "focus" ? "focus-visible" : fixture.state,
    entered: fixture.proof.status === "verified",
    stateWitnesses: fixture.proof.witnesses,
    ...(fixture.proof.held && {
      heldProof: {
        state: fixture.proof.held.state === "focus" ? "focus-visible" : fixture.proof.held.state,
        nodes: fixture.proof.held.nodes,
      },
    }),
    context: contextFor(fixture),
    elements: fixture.nodes.flatMap(node => [
      toProbeElement(node),
      ...(node.pseudos ?? []).map(pseudo => toProbeElement(
        pseudo, pseudo.parent ?? node.id, probePseudoParts(snapshot.component, node, pseudo),
      )),
    ]),
  }));
}
