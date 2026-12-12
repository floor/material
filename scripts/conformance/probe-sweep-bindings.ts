import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { mkdir, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { bindings } from "./matrix-bindings";
import { snapshotPaletteRoles } from "./probe-component-proof-bindings";
import { readSweepCapture } from "./probe-sweep-capture-bindings";
import { bindProbeTokens, matchesProbeContext, permuteProbeRoles, removeProbePart, type BinderInput, type BindingCandidate } from "./probe-bindings";
import { publishedReviewInventory, reviewedProbeBindings, type PublishedRow } from "./probe-reviewed-bindings";
import { probePaintProperty, resolveProbeCatalogue, resolveProbeTargets } from "./probe-resolver-bindings";
import { runtimeBindingTarget, runtimeProbeRoles, type RuntimeProbeManifest } from "./probe-runtime-bindings";
import { sassWitnesses, type SassSidecar } from "./probe-sass-bindings";
import { snapshotCases, type DeclaredProbeGap, type ProbeSnapshot } from "./probe-snapshot-bindings";
import { tokenComponentFor } from "./token-generator";

const probeOnlyFixture = "scroll-field";

function reviewedAddress(candidate: Pick<BindingCandidate, "case" | "element" | "property">) {
  return JSON.stringify([candidate.case, candidate.element, candidate.property]);
}

export function sweepComponent(
  fixture: string,
  published: readonly PublishedRow[],
  snapshot?: ProbeSnapshot,
  manifest?: RuntimeProbeManifest,
  sidecar?: SassSidecar,
  servedSheets: readonly string[] = [],
) {
  const binding = bindings.find(row => row.fixture === fixture);
  if (!binding && (fixture !== probeOnlyFixture || published.length)) {
    throw new Error(`Unknown sweep fixture: ${fixture}`);
  }
  const component = binding?.id ?? probeOnlyFixture;
  const inventory = publishedReviewInventory(component, published);
  const knownTokens = new Set(inventory.flatMap(row => [...row.tokens]));
  const catalogue = resolveProbeCatalogue().filter(row => row.cataloguePage && tokenComponentFor(row.cataloguePage, row.token) === component);
  const byToken = new Map(catalogue.map(row => [row.token, row]));
  const resolved = resolveProbeTargets(new Set([component]), manifest !== undefined);
  const bypass = new Map(resolved.bypass.map(row => [row.resolution.token, row]));
  const verified = snapshot !== undefined && sidecar !== undefined;
  const candidates: Array<{ token: string; cataloguePage: string; binding: BindingCandidate }> = [];
  const contradictions = [];
  const review = [];
  const remaining = [];
  const protectedAddresses = new Map<string, string>();
  const declaredGaps: Array<DeclaredProbeGap & { case: string; capturedPart?: string }> = [];
  const declaredByToken = new Map<string, (typeof declaredGaps)[number]>();
  const literalOnly = new Set<string>();
  const unrestrictedFalse: Array<ReturnType<typeof bindProbeTokens>[number]> = [];
  const reviewedFalse: Array<ReturnType<typeof bindProbeTokens>[number]> = [];
  let permutations = 0;
  let reviewedPermutations = 0;
  let removalAttempts = 0;
  let removalFailures = 0;
  let results = new Map<string, ReturnType<typeof bindProbeTokens>[number]>();

  if (verified) {
    if (snapshot.component !== fixture || snapshot.theme.kind !== "probe" || !servedSheets.includes(manifest?.css.file ?? "styles.css")) {
      throw new Error(`Expected a matching probe receipt and served stylesheets for ${fixture}`);
    }
    const delivered = sassWitnesses(snapshot, sidecar, servedSheets);
    const cases = snapshotCases(snapshot).map(row => ({ ...row, component }));
    const allTargets = manifest ? resolved.targets.map(runtimeBindingTarget) : resolved.targets;
    for (const [index, raw] of snapshot.cases.entries()) {
      const fixtureCase = cases[index]!;
      const tooltipSurface = fixture === "tooltip" && fixtureCase.id === "plain/hover" &&
        raw.captureGap?.status === "declared gap" && raw.captureGap.part === "surface";
      const declarations = [...raw.declaredGaps ?? [], ...(tooltipSurface ? [{
        part: "container", capturedPart: raw.captureGap!.part, reason: raw.captureGap!.reason,
        disposition: "literal" as const,
      }] : [])];
      for (const declaration of declarations) {
        if (!declaration.part || !declaration.reason ||
            (declaration.disposition !== "literal" && declaration.disposition !== "fixture-gap")) {
          throw new Error(`Invalid declared probe gap in ${fixtureCase.id}`);
        }
        const gap = { case: fixtureCase.id, ...declaration };
        declaredGaps.push(gap);
        for (const target of allTargets) {
          if (target.part !== gap.part) continue;
          if (matchesProbeContext(fixtureCase, target)) declaredByToken.set(target.token, gap);
          // The plain tooltip's rest tokens describe the surface drawn on hover.
          if (fixture === "tooltip" && fixtureCase.id === "plain/hover" && gap.part === "container" &&
              declaration.disposition === "literal" && target.state === "rest" &&
              matchesProbeContext({ ...fixtureCase, state: "rest" }, target)) {
            declaredByToken.set(target.token, gap);
            literalOnly.add(target.token);
          }
        }
      }
    }
    const targets = allTargets.filter(target => !literalOnly.has(target.token));
    const roleMarkers = manifest ? runtimeProbeRoles(snapshot, manifest) : snapshotPaletteRoles(snapshot);
    const allowedRoleCollisions = manifest?.typographyCollisions.map(group => group.map(role => "md.sys.typescale." + role));
    const input: BinderInput = { cases, targets, roles: roleMarkers, allowedRoleCollisions, sidecar: delivered.sidecar, parts: delivered.parts };
    results = new Map(bindProbeTokens(input).map(row => [row.token, row]));
    const targetsByToken = new Map(targets.map(target => [target.token, target]));
    const permuted = permuteProbeRoles(input);
    const permutedByToken = new Map(permuted.map(target => [target.token, target]));
    permutations = permuted.length;
    unrestrictedFalse.push(...bindProbeTokens({ ...input, targets: permuted }).filter(row => row.state === "bound"));
    const fixtures = new Map(cases.filter(row => row.entered).map(row => [row.id, row]));

    for (const { id, row } of inventory) {
      if (!row) continue;
      if (row.boundPart) {
        protectedAddresses.set(reviewedAddress({
          case: row.case, element: row.boundPart.bindingElement, property: row.boundPart.bindingProperty,
        }), id);
        continue;
      }
      const property = probePaintProperty(row.probe);
      if (!property) continue;
      for (const node of fixtures.get(row.case)?.elements ?? []) {
        if (node.partNames.includes(row.probe.part)) {
          protectedAddresses.set(reviewedAddress({ case: row.case, element: node.id, property }), id);
        }
      }
    }

    const { reviewed } = reviewedProbeBindings(component, published, targets, cases);
    for (const expected of reviewed) {
      const target = targetsByToken.get(expected.token);
      const captured = fixtures.get(expected.case);
      if (!target || !captured) continue;
      const found = bindProbeTokens({ ...input, targets: [target], cases: [captured] })[0];
      const swapped = permutedByToken.get(expected.token);
      // A cited row the matrix records as spec drift publishes a declared role
      // the implementation does not paint (OnSurface against Compose's
      // OnSurfaceVariant). Its permutation lands on the painted role, so that
      // control would fire on the recorded drift itself, not on a false
      // binding. The skip names that cited row only, and only while the row
      // does not bind under its own declared role.
      if (swapped && !(found?.state !== "bound" && expected.drift)) {
        reviewedPermutations++;
        const controlled = bindProbeTokens({ ...input, targets: [swapped], cases: [captured] })[0];
        if (controlled?.state === "bound") reviewedFalse.push(controlled);
      }
      if (found?.state !== "bound") continue;
      const candidate = found.candidates[0]!;
      if (reviewedAddress(candidate) !== reviewedAddress(expected)) {
        contradictions.push({ cataloguePage: byToken.get(expected.token)?.cataloguePage, expected, observed: candidate });
      }
    }
    for (const result of results.values()) {
      if (result.state !== "bound" || knownTokens.has(result.token)) continue;
      const candidate = result.candidates[0]!;
      const target = targetsByToken.get(result.token);
      const captured = fixtures.get(candidate.case);
      if (!target || !captured || protectedAddresses.has(reviewedAddress(candidate))) continue;
      removalAttempts++;
      const altered = removeProbePart({ ...input, cases: [captured] }, component, target.part);
      const controlled = bindProbeTokens({ ...input, cases: altered, targets: [target] })[0];
      if (altered[0]?.elements.length === captured.elements.length || controlled?.state !== "fixture-gap") removalFailures++;
    }
  }

  for (const resolution of catalogue) {
    const { token, cataloguePage, state } = resolution;
    if (!cataloguePage || knownTokens.has(token)) continue;
    const identity = { cataloguePage, token };
    const refusal = bypass.get(token);
    if (state !== "measured" && state !== "not-yet-measured") {
      remaining.push({ ...identity, state, reason: refusal?.reason ?? resolution.reasonCode ?? state });
    } else if (refusal) {
      remaining.push({ ...identity, state: "literal", reason: refusal.reason });
    } else if (!verified) {
      remaining.push({ ...identity, state: "fixture-gap", reason: "Probe capture unavailable" });
    } else {
      const result = results.get(token);
      const candidate = result?.state === "bound" ? result.candidates[0] : undefined;
      const publishedRow = candidate && protectedAddresses.get(reviewedAddress(candidate));
      const failedControl = unrestrictedFalse.length > 0 || reviewedFalse.length > 0 || removalFailures > 0;
      if (candidate && !publishedRow && !failedControl) {
        candidates.push({ ...identity, binding: candidate });
      } else if (candidate || result?.state === "review") {
        const reason = publishedRow ? "Binding address already belongs to a reviewed row"
          : candidate ? "Component failed a negative control" : result!.reason;
        review.push({ ...identity, reason, candidates: result!.candidates, ...(publishedRow && { publishedRow }) });
      } else {
        const declared = declaredByToken.get(token);
        remaining.push({ ...identity, state: declared?.disposition ?? result?.state ?? "literal",
          reason: declared ? `Declared gap: ${declared.reason}` : result?.reason ?? "No probe target" });
      }
    }
  }

  const unverifiedCases = verified ? snapshot.cases.filter(row => row.proof.status !== "verified")
    .map(row => ({ case: row.id, state: row.state })) : [];
  const capturedCases = verified ? snapshot.caseCount : 0;
  const reviewedDeclaredGaps = [...declaredByToken].filter(([token]) => knownTokens.has(token))
    .map(([token, gap]) => ({ token, publishedRows: inventory.filter(row => row.tokens.has(token)).map(row => row.id), ...gap }));
  const unattributedReviewed = inventory.filter(row => row.tokens.size === 0).map(row => row.id);
  return { component, fixture, verified, capturedCases, unverifiedCases, protectedTokens: knownTokens.size, unattributedReviewed, candidates, contradictions, review, remaining, declaredGaps, reviewedDeclaredGaps,
    permutation: { attempted: permutations, falseBindings: unrestrictedFalse.length,
      reviewedAttempts: reviewedPermutations, reviewedFalseBindings: reviewedFalse.length,
      unrestricted: unrestrictedFalse, reviewed: reviewedFalse },
    removal: { attempted: removalAttempts, failures: removalFailures } };
}

type ReviewedLiteral = { publishedRow: string; token: string; cataloguePage: string };
type ReviewedLiteralProjection = {
  schema: 1;
  head: string;
  components: Record<string, {
    reviewedLiteralEvidence: readonly ReviewedLiteral[];
    reviewedLiteralUnresolved: readonly ReviewedLiteral[];
  }>;
};

function protectedLiteralProjection(
  projection: ReviewedLiteralProjection | undefined,
  component: string,
  published: readonly PublishedRow[],
) {
  const view = projection?.components[component];
  if (!view) return;
  const inventory = new Map(publishedReviewInventory(component, published).map(row => [row.id, row.tokens]));
  for (const row of [...view.reviewedLiteralEvidence, ...view.reviewedLiteralUnresolved]) {
    if (!inventory.get(row.publishedRow)?.has(row.token) || tokenComponentFor(row.cataloguePage, row.token) !== component) {
      throw new Error(`Literal evidence does not name a protected reviewed row: ${row.publishedRow}`);
    }
  }
  return { ...view, reviewedLiteralEvidenceHead: projection.head };
}

function increment(tally: Record<string, number>, key: string, count = 1): void {
  if (count > 0) tally[key] = (tally[key] ?? 0) + count;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    captures: { type: "string" }, sidecar: { type: "string" }, manifest: { type: "string" },
    sheets: { type: "string" }, "reviewed-literals": { type: "string" }, out: { type: "string" },
  } });
  if (!values.captures || !values.sidecar || !values.sheets || !values.out) {
    throw new Error("Usage: bun run scripts/conformance/probe-sweep-bindings.ts --captures=<dir> --sidecar=<json> [--manifest=<json>] --sheets=<json> [--reviewed-literals=<json>] --out=<dir>");
  }
  const [delivery, manifest, sheets]: [SassSidecar, RuntimeProbeManifest | undefined, Record<string, readonly string[]>] = await Promise.all([
    Bun.file(values.sidecar).json(), values.manifest ? Bun.file(values.manifest).json() : undefined, Bun.file(values.sheets).json(),
  ]);
  const literalProjection: ReviewedLiteralProjection | undefined = values["reviewed-literals"]
    ? await Bun.file(values["reviewed-literals"]).json() : undefined;
  if (literalProjection && literalProjection.schema !== 1) throw new Error("Unsupported reviewed literal projection");
  await mkdir(values.out, { recursive: true });
  const out = await realpath(values.out);
  const matrix = await realpath(join(import.meta.dir, "../../conformance/matrix"));
  if (out === matrix || out.startsWith(matrix + sep)) throw new Error("Write probe reports outside the reviewed matrix");
  const head = Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
  const runKey = createHash("sha256").update(JSON.stringify([head, values.captures, delivery, manifest, sheets, literalProjection])).digest("hex");
  const totals = [];
  const remainingByCause: Record<string, number> = {};
  const excludedByCause: Record<string, number> = {};
  const failures: { fixture: string; error: string }[] = [];
  const declaredGaps: Array<DeclaredProbeGap & { fixture: string; case: string }> = [];
  const roster: Array<{ id: string; fixture: string; hasMatrix: boolean }> = bindings.map(({ id, fixture }) =>
    ({ id, fixture, hasMatrix: true }));
  if (Object.hasOwn(sheets, probeOnlyFixture)) {
    roster.push({ id: probeOnlyFixture, fixture: probeOnlyFixture, hasMatrix: false });
  }
  for (const { id, fixture, hasMatrix } of roster) {
    const capture = join(values.captures, `${fixture}.json`);
    const report = Bun.file(join(out, `${id}.probe-report.json`));
    const published: PublishedRow[] = hasMatrix
      ? (await Bun.file(join(matrix, `${id}.json`)).json()).component.properties : [];
    // Completed pages are atomically renamed by the dumper. Restat them on every replay.
    const file = await stat(capture).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    const inputKey = createHash("sha256").update(JSON.stringify([
      runKey, file && [file.ino, file.size, file.mtimeMs, file.ctimeMs],
      published.map(row => [row.id, row.m3Token, row.m3Tokens, row.status?.spec ?? null]),
    ])).digest("hex");
    const previous = await report.exists() ? await report.json() as ReturnType<typeof sweepComponent> & {
      inputKey?: string;
      captureError?: string;
    } : undefined;
    let result: ReturnType<typeof sweepComponent>;
    const reviewedLiterals = protectedLiteralProjection(literalProjection, id, published);
    if (previous?.inputKey === inputKey && !previous.captureError) {
      result = previous;
    } else {
      let captureError: string | undefined;
      try {
        const properties = new Set(resolveProbeTargets(new Set([id]), manifest !== undefined).targets.flatMap(target =>
          [target.property, ...(target.alternateProperty ? [target.alternateProperty] : [])]));
        const snapshot = file ? await readSweepCapture(capture, properties) : undefined;
        result = sweepComponent(fixture, published, snapshot, manifest, delivery, sheets[fixture]);
      } catch (error) {
        captureError = error instanceof Error ? error.message : String(error);
        failures.push({ fixture, error: captureError });
        result = sweepComponent(fixture, published);
      }
      await Bun.write(report,
        JSON.stringify({ head, inputKey, ...result, captureError, ...reviewedLiterals }, null, 2) + "\n");
    }
    declaredGaps.push(...result.declaredGaps.map(gap => ({ fixture, ...gap })));
    for (const row of result.remaining) {
      const unresolved = row.state === "fixture-gap" || row.state === "literal";
      increment(unresolved ? remainingByCause : excludedByCause, `${row.state}: ${row.reason}`);
    }
    for (const row of result.review) increment(remainingByCause, `review: ${row.reason}`);
    increment(remainingByCause, "binding-ready: Awaiting real-theme measurement", result.candidates.length);
    totals.push({ component: id, verified: result.verified, capturedCases: result.capturedCases,
      unverifiedCases: result.unverifiedCases.length, bindingReady: result.candidates.length, newlyMeasured: 0,
      review: result.review.length, remaining: result.remaining.length, contradictions: result.contradictions.length,
      permutation: result.permutation, removal: result.removal,
      reviewedLiteralEvidence: reviewedLiterals?.reviewedLiteralEvidence.length ?? 0,
      reviewedLiteralUnresolved: reviewedLiterals?.reviewedLiteralUnresolved.length ?? 0 });
  }
  const mapped = new Set(roster.map(row => row.id));
  const missingFixtures = resolveProbeCatalogue().filter(row => row.cataloguePage && !mapped.has(tokenComponentFor(row.cataloguePage, row.token)));
  for (const row of missingFixtures) {
    const unresolved = row.state === "measured" || row.state === "not-yet-measured";
    const reason = unresolved ? "fixture-gap: No fixture family" : `${row.state}: ${row.reasonCode ?? row.state}`;
    increment(unresolved ? remainingByCause : excludedByCause, reason);
  }
  const counts = {
    figuresComplete: failures.length === 0 && totals.every(row => row.verified),
    receivedFixtures: totals.filter(row => row.verified).length,
    expectedFixtures: totals.length,
    capturedCases: totals.reduce((sum, row) => sum + row.capturedCases, 0),
    unverifiedCases: totals.reduce((sum, row) => sum + row.unverifiedCases, 0),
    newlyMeasured: 0,
    bindingReady: totals.reduce((sum, row) => sum + row.bindingReady, 0),
    reviewQueue: totals.reduce((sum, row) => sum + row.review, 0),
    protectedContradictions: totals.reduce((sum, row) => sum + row.contradictions, 0),
    reviewedLiteralEvidence: totals.reduce((sum, row) => sum + row.reviewedLiteralEvidence, 0),
    reviewedLiteralUnresolved: totals.reduce((sum, row) => sum + row.reviewedLiteralUnresolved, 0),
    remainingNotYet: Object.values(remainingByCause).reduce((sum, count) => sum + count, 0),
    falseBindings: totals.reduce((sum, row) => sum + row.permutation.falseBindings + row.permutation.reviewedFalseBindings, 0),
    removalFailures: totals.reduce((sum, row) => sum + row.removal.failures, 0),
  };
  await Bun.write(join(out, "probe-sweep-summary.json"), JSON.stringify({
    head, inputs: values, measurementStatus: "Probe binding only; real-theme receipts are required for new measured rows",
    counts, totals, remainingByCause, excludedByCause, declaredGaps, missingFixtures, failures,
  }, null, 2) + "\n");
  if (failures.length) process.exitCode = 1;
}
