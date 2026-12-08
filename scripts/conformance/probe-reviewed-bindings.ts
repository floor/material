import publishedSpecs from "../../conformance/spec-values.json";
import { bindings, matrixRowId } from "./matrix-bindings";
import type { SpecReference } from "./matrix-types";
import type { BindingTarget, ProbeCase } from "./probe-bindings";
import type { ReviewedProbeBinding } from "./probe-proof-bindings";
import { probePaintProperty } from "./probe-resolver-bindings";
import { loadComponentTables } from "./token-generator";

export type PublishedRow = { id: string; m3Token?: string; m3Tokens?: readonly string[]; status?: { spec?: string; compose?: string } };
type Unavailable = { row: string; token?: string; reason: string; required: boolean };

const references: Record<string, SpecReference & { token?: string }> = publishedSpecs;

/** Published row identity is independent of fixture coverage and the probe result. */
export function publishedReviewInventory(component: string, published: readonly PublishedRow[]) {
  if (!published.length) return [];
  const componentBinding = bindings.find(binding => binding.id === component);
  if (!componentBinding) throw new Error(`Missing matrix bindings for ${component}`);
  const byId = new Map(componentBinding.rows.map(row => [matrixRowId(component, row.key), row]));
  const approved = new Map<string, string[]>();
  for (const [token, id] of Object.entries(loadComponentTables(component)?.approved ?? {})) {
    const tokens = approved.get(id) ?? [];
    tokens.push(token);
    approved.set(id, tokens);
  }
  return published.map(({ id, m3Token, m3Tokens }) => {
    const row = byId.get(id);
    const reference = references[id];
    const section = reference?.section.split(" · ").at(-1);
    const cited = section && /^md\.comp\.[a-z0-9.-]+$/.test(section) ? section : undefined;
    const tokens = new Set([
      m3Token, row?.m3Token, reference?.token, cited,
      ...(m3Tokens ?? []), ...(row?.m3Tokens ?? []), ...(approved.get(id) ?? []),
    ]
      .filter(token => token !== undefined));
    return { id, row, tokens };
  });
}

export function reviewedProbeBindings(
  component: string,
  published: readonly PublishedRow[],
  targets: readonly BindingTarget[],
  cases: readonly ProbeCase[],
) {
  const targetsInComponent = new Set(targets.filter(target => target.component === component).map(target => target.token));
  const fixtureCases = new Map(cases.filter(fixture => fixture.component === component && fixture.entered)
    .map(fixture => [fixture.id, fixture]));
  const driftRows = new Set(published.filter(row => row.status?.spec === "drift").map(row => row.id));
  const reviewed: ReviewedProbeBinding[] = [];
  const unavailable: Unavailable[] = [];

  for (const { id, row, tokens } of publishedReviewInventory(component, published)) {
    if (!tokens.size || !row) {
      unavailable.push({ row: id, required: !row, reason: row ? "No pinned token citation or approved alias" : "No matrix row binding" });
      continue;
    }
    const property = row.boundPart?.bindingProperty ?? probePaintProperty(row.probe);
    const fixture = fixtureCases.get(row.case);
    const elements = fixture?.elements.filter(element => row.boundPart
      ? element.id === row.boundPart.bindingElement : element.partNames.includes(row.probe.part)) ?? [];
    for (const token of tokens) {
      if (!targetsInComponent.has(token)) {
        unavailable.push({ row: id, token, required: false, reason: "Token uses the literal or excluded path" });
      } else if (!property || elements.length !== 1) {
        const reason = !property ? "Reviewed probe does not read a single paint property" : !fixture
          ? "Reviewed fixture case is absent or unverified" : "Reviewed part does not identify a unique element";
        unavailable.push({ row: id, token, required: true, reason });
      } else {
        reviewed.push({ token, case: row.case, element: elements[0]!.id, property, ...(driftRows.has(id) && { drift: true }) });
      }
    }
  }
  return { reviewed, unavailable };
}
