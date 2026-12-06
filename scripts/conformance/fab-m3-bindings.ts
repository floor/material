// fab-m3-bindings.ts — case ids for the FAB active-spine rows.
//
// The generator owns the probes. This file only names the fixture case.
// Surface, branded and lowered tokens stay unmounted: the factory paints none
// of them. M3 small is the fixture's default size.

import { generate, type ComponentMap, type GeneratedRow, type Refusal } from "./m3-bindings";

const colours = ["primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container"];

export function fabCase(suffix: string, tokenSet: string | null): string {
  if (!tokenSet || tokenSet.includes(".surface") || tokenSet.includes(".branded") || suffix.startsWith("lowered")) return "";
  const colour = colours.find(name => tokenSet === `md.comp.fab.${name}`);
  const interaction = /^(hovered|hover)\./.test(suffix) ? "hover"
    : /^(focused|focus)\./.test(suffix) ? "focus"
    : /^pressed\./.test(suffix) ? "pressed"
    : null;
  if (colour) return interaction ? `${colour}/default/${interaction}` : `${colour}/default/rest`;
  const size = tokenSet === "md.comp.fab" || tokenSet.endsWith(".small") ? "default"
    : tokenSet.endsWith(".medium") ? "medium"
    : tokenSet.endsWith(".large") ? "large"
    : null;
  return size ? `size/${size}/rest` : "";
}

const fabMap: ComponentMap = {
  fixture: "fab",
  id: "fab",
  caseFor: fabCase,
  parts: { root: "root", label: "root", icon: "icon", paint: "state layer" },
  keyFor: (_suffix, token) => token.token.slice("md.comp.fab.".length).replaceAll(".", "-"),
};

export function fabCandidates(): { rows: GeneratedRow[]; unmounted: GeneratedRow[]; refusals: Refusal[] } {
  const generated = generate("fab", fabMap, { includeState: true });
  const rows = generated.rows.filter(row => row.case !== "");
  const unmounted = generated.rows.filter(row => row.case === "");
  if (new Set(rows.map(row => row.key)).size !== rows.length) throw new Error("Repeated FAB token row key");
  return { rows, unmounted, refusals: generated.refusals };
}
