// catalogue-audit.ts — place every active spine token, or fail.
//
// placeable: the generator's first matching rule names the property and the
// probe part, and the component map returns a fixture case. All three are
// required. manual: the component map records a why, because a person places
// the row. notMeasurable: one category only — motion (a spring, duration,
// easing, or path), haptics (a vibration or click feel), android-only (a
// platform resource this DOM does not have), or behaviour (a state machine or
// interaction policy with no painted result). A token in none of the three is
// unplaced. The process exits non-zero. Nothing is dropped and nothing is guessed.
//
//   bun scripts/conformance/catalogue-audit.ts
//   bun scripts/conformance/catalogue-audit.ts --component split-button

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import reference from "../../conformance/m3-tokens-2026-12-01_23-50-07.json" with { type: "json" };
import { RULES, suffixOf, type ComponentMap, type PartNames } from "./m3-bindings";
import type { Probe } from "./matrix-types";

export const notMeasurableCategories = ["motion", "haptics", "android-only", "behaviour"] as const;
export type NotMeasurableCategory = (typeof notMeasurableCategories)[number];

export type Placement =
  | { kind: "placeable"; rule: string; part: string; caseId: string }
  | { kind: "manual"; why: string }
  | { kind: "notMeasurable"; category: NotMeasurableCategory }
  | { kind: "unplaced"; reason: string };

type SpineToken = { token: string; set: string | null };
type ManualEntry = { match: RegExp; why: string };
type NotMeasurableEntry = { match: RegExp; category: NotMeasurableCategory };
type CatalogueModule = {
  catalogueMap?: ComponentMap;
  manualPlacements?: ManualEntry[];
  notMeasurable?: NotMeasurableEntry[];
};

const spine = reference.components as Record<string, { tokens: SpineToken[] }>;

const probePart = (probe: Probe): string => probe.part;

const partNames = (parts: PartNames): Set<string> => new Set(Object.values(parts).filter((name): name is string => !!name));

export function placeToken(token: SpineToken, map: ComponentMap | undefined, manual: ManualEntry[], held: NotMeasurableEntry[]): Placement {
  const suffix = suffixOf(token.token, token.set);
  const rule = RULES.find(entry => entry.match.test(suffix));
  if (rule && map) {
    const caseId = map.caseFor(suffix, token.set);
    const part = probePart(rule.probe(suffix.match(rule.match) as RegExpMatchArray, map.parts));
    if (caseId && partNames(map.parts).has(part)) return { kind: "placeable", rule: rule.match.source, part, caseId };
  }
  const manualHit = manual.find(entry => entry.match.test(suffix));
  if (manualHit) return { kind: "manual", why: manualHit.why };
  const heldHit = held.find(entry => entry.match.test(suffix));
  if (heldHit) return { kind: "notMeasurable", category: heldHit.category };
  if (!rule) return { kind: "unplaced", reason: `no rule for suffix "${suffix}"` };
  if (!map) return { kind: "unplaced", reason: `rule matched "${suffix}", no component map` };
  const caseId = map.caseFor(suffix, token.set);
  if (!caseId) return { kind: "unplaced", reason: `rule matched "${suffix}", no fixture case` };
  return { kind: "unplaced", reason: `rule matched "${suffix}", probe part is not on the component map` };
}

export async function loadCatalogue(componentId: string): Promise<CatalogueModule> {
  const path = join(import.meta.dir, `${componentId}-m3-bindings.ts`);
  const present = (await readdir(import.meta.dir)).includes(`${componentId}-m3-bindings.ts`);
  if (!present) return {};
  const loaded = await import(path) as CatalogueModule;
  return loaded;
}

export async function auditComponent(componentId: string) {
  const component = spine[componentId];
  if (!component) throw new Error(`No spine component ${componentId}`);
  const loaded = await loadCatalogue(componentId);
  const rows = component.tokens.map(token => ({ token: token.token, placement: placeToken(token, loaded.catalogueMap, loaded.manualPlacements ?? [], loaded.notMeasurable ?? []) }));
  const counts = { active: rows.length, placeable: 0, manual: 0, notMeasurable: 0, unplaced: 0 };
  for (const row of rows) counts[row.placement.kind] += 1;
  if (counts.placeable + counts.manual + counts.notMeasurable + counts.unplaced !== counts.active) {
    throw new Error(`${componentId}: placement count does not match the active spine`);
  }
  return { componentId, counts, rows };
}

const detail = (placement: Placement): string => {
  if (placement.kind === "placeable") return `${placement.part} case ${placement.caseId}`;
  if (placement.kind === "manual") return placement.why;
  if (placement.kind === "notMeasurable") return placement.category;
  return placement.reason;
};

export function formatAudit(results: Awaited<ReturnType<typeof auditComponent>>[]): string {
  const lines = ["component\tactive\tplaceable\tmanual\tnotMeasurable\tunplaced"];
  for (const result of results) {
    const counts = result.counts;
    lines.push([result.componentId, counts.active, counts.placeable, counts.manual, counts.notMeasurable, counts.unplaced].join("\t"));
  }
  for (const result of results) {
    for (const row of result.rows) lines.push(`${result.componentId}\t${row.placement.kind}\t${detail(row.placement)}\t${row.token}`);
  }
  const unplaced = results.reduce((sum, result) => sum + result.counts.unplaced, 0);
  lines.push(unplaced === 0 ? "catalogue-audit: every active token is placed" : `catalogue-audit: ${unplaced} active token(s) unplaced`);
  return lines.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const selected = args[args.indexOf("--component") + 1];
  const ids = selected && selected !== "--component" ? [selected] : Object.keys(spine);
  const results = await Promise.all(ids.map(id => auditComponent(id)));
  console.log(formatAudit(results));
  if (results.some(result => result.counts.unplaced > 0)) process.exit(1);
}
