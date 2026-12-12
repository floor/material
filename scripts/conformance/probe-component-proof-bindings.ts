import { createHash } from "node:crypto";
import type { ProbeRole, SassPartWitness, SassWitness } from "./probe-bindings";
import { proveProbeBindings } from "./probe-proof-bindings";
import { resolveProbeTargets } from "./probe-resolver-bindings";
import { reviewedProbeBindings, type PublishedRow } from "./probe-reviewed-bindings";
import { runtimeBindingTarget, runtimeProbeRoles, type RuntimeProbeManifest } from "./probe-runtime-bindings";
import { snapshotCases, type ProbeSnapshot, type ProbeStylesheet } from "./probe-snapshot-bindings";

export type WitnessBuild = {
  /** Digests of the compiled sheets that supplied the witness selectors. */
  css: readonly ProbeStylesheet[];
  sidecar: readonly SassWitness[];
  parts?: readonly SassPartWitness[];
};

type ProofScope =
  | { kind: "full"; roles: readonly ProbeRole[] }
  | { kind: "colour" | "runtime" }
  | { kind: "manifest"; manifest: RuntimeProbeManifest };

const colourPrefix = "md.sys.color.";
const shapePrefix = "md.sys.shape.corner.";

function snapshotColourRoles(snapshot: ProbeSnapshot): ProbeRole[] {
  const colour = snapshot.theme.colour;
  if (!colour) {
    throw new Error("Colour proof requires the runtime probe palette receipt");
  }
  const digest = createHash("sha256").update(JSON.stringify(colour.hexByRole)).digest("hex");
  if (digest !== colour.sha256) throw new Error("Runtime probe palette digest does not match");
  return Object.entries(colour.hexByRole).map(([role, value]) => ({
    id: colourPrefix + role, kind: "colour", markers: [{ value, channel: "rgb" }],
  }));
}

function snapshotShapeRoles(snapshot: ProbeSnapshot): ProbeRole[] {
  const shape = snapshot.theme.shape;
  if (!shape) throw new Error("Runtime proof requires the shape probe receipt");
  const digest = createHash("sha256").update(JSON.stringify(shape.valueByRole)).digest("hex");
  if (digest !== shape.sha256) throw new Error("Runtime probe shape digest does not match");
  return Object.entries(shape.valueByRole).map(([role, value]) => ({
    id: shapePrefix + role, kind: "shape", markers: [{ value }],
  }));
}

export function snapshotPaletteRoles(snapshot: ProbeSnapshot): ProbeRole[] {
  return [...snapshotColourRoles(snapshot), ...snapshotShapeRoles(snapshot)];
}

function verifyWitnessBuild(snapshot: ProbeSnapshot, witnesses: WitnessBuild) {
  if (snapshot.theme.kind !== "probe") throw new Error("Binding proof requires a probe-theme receipt");
  if (!witnesses.css.length || !witnesses.sidecar.length) {
    throw new Error("Binding proof requires stylesheet receipts and Sass witnesses");
  }
  const captured = new Map(snapshot.theme.css.map(sheet => [sheet.file, sheet.sha256]));
  for (const { file, sha256 } of witnesses.css) {
    if (!/^[0-9a-f]{64}$/.test(sha256) || captured.get(file) !== sha256) {
      throw new Error(`Sass witness stylesheet does not match the probe snapshot: ${file}`);
    }
  }
}

export function provePublishedComponent(
  snapshot: ProbeSnapshot,
  witnesses: WitnessBuild,
  published: readonly PublishedRow[],
  removedPart: string,
  scope: ProofScope,
) {
  verifyWitnessBuild(snapshot, witnesses);
  const component = snapshot.component;
  const cases = snapshotCases(snapshot);
  const resolved = resolveProbeTargets(new Set([component]), scope.kind === "manifest");
  const targets = scope.kind === "manifest" ? resolved.targets.map(runtimeBindingTarget)
    : scope.kind === "full" ? resolved.targets : resolved.targets.filter(target =>
      target.role?.startsWith(colourPrefix) || (scope.kind === "runtime" && target.role?.startsWith(shapePrefix)));
  const proofRoles = scope.kind === "manifest" ? runtimeProbeRoles(snapshot, scope.manifest)
    : scope.kind === "full" ? scope.roles
      : scope.kind === "runtime" ? snapshotPaletteRoles(snapshot) : snapshotColourRoles(snapshot);
  if (!proofRoles.length) throw new Error("Binding proof requires probe role markers");
  const { reviewed, unavailable } = reviewedProbeBindings(component, published, targets, cases);
  const allowedRoleCollisions = scope.kind === "manifest"
    ? scope.manifest.typographyCollisions.map(group => group.map(role => "md.sys.typescale." + role)) : undefined;
  const proof = proveProbeBindings({ cases, targets, roles: proofRoles, allowedRoleCollisions, sidecar: witnesses.sidecar, parts: witnesses.parts },
    reviewed, { component, part: removedPart });
  const reviewedTokens = new Set([...reviewed, ...unavailable].map(row => row.token));
  return {
    component,
    scope: scope.kind,
    ...proof,
    bypass: resolved.bypass,
    unavailable,
    newBindings: proof.results.filter(row => row.state === "bound" && !reviewedTokens.has(row.token)),
    passed: proof.passed && unavailable.every(row => !row.required),
  };
}
