import { generatedTokenSpec } from "./token-generator";
import type { Aspect, Probe, RowSpec } from "./matrix-types";

type PinnedInput = readonly [
  token: string,
  property: string,
  aspect: Aspect,
  fixtureCase: string,
  probe: Probe,
  variant?: string,
];

/** A hand row whose citation is the pinned token spec, not a spec-values entry. */
export function pinnedRows(component: string, rows: readonly PinnedInput[]): RowSpec[] {
  const seen = new Set<string>();
  return rows.map(([token, property, aspect, fixtureCase, probe, variant]) => {
    const key = "pinned/" + token.replace(/^md\.comp\./, "").replaceAll(".", "-");
    if (seen.has(key)) throw new Error(`repeated pinned row ${key}`);
    seen.add(key);
    const id = `${component}/${key}`;
    if (!/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/.test(id)) throw new Error(`pinned row id is not a url id: ${id}`);
    const spec = generatedTokenSpec(component, token);
    if (!spec) throw new Error(`missing pinned spec for ${token}`);
    return [key, property, aspect, fixtureCase, probe, undefined, variant, token, spec];
  });
}
