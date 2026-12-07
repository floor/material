import type { ProbeRole, SassWitness } from "./probe-bindings";
import { proveProbeBindings } from "./probe-proof-bindings";
import { resolveProbeTargets } from "./probe-resolver-bindings";
import { reviewedProbeBindings, type PublishedRow } from "./probe-reviewed-bindings";
import { snapshotCases, type ProbeSnapshot, type ProbeStylesheet } from "./probe-snapshot-bindings";

type WitnessBuild = {
  /** Digests of the compiled sheets that supplied the witness selectors. */
  css: readonly ProbeStylesheet[];
  roles: readonly ProbeRole[];
  sidecar: readonly SassWitness[];
};

function verifyWitnessBuild(snapshot: ProbeSnapshot, witnesses: WitnessBuild) {
  if (snapshot.theme.kind !== "probe") throw new Error("Binding proof requires a probe-theme receipt");
  if (!witnesses.css.length || !witnesses.roles.length || !witnesses.sidecar.length) {
    throw new Error("Binding proof requires stylesheet receipts, role markers and Sass witnesses");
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
) {
  verifyWitnessBuild(snapshot, witnesses);
  const component = snapshot.component;
  const cases = snapshotCases(snapshot);
  const { targets, bypass } = resolveProbeTargets(new Set([component]));
  const { reviewed, unavailable } = reviewedProbeBindings(component, published, targets, cases);
  const proof = proveProbeBindings({ cases, targets, roles: witnesses.roles, sidecar: witnesses.sidecar }, reviewed,
    { component, part: removedPart });
  const reviewedTokens = new Set([...reviewed, ...unavailable].map(row => row.token));
  return {
    component,
    ...proof,
    bypass,
    unavailable,
    newBindings: proof.results.filter(row => row.state === "bound" && !reviewedTokens.has(row.token)),
    passed: proof.passed && unavailable.every(row => !row.required),
  };
}
