// fab-m3-bindings.ts — case ids for the FAB active-spine rows.
//
// The combined catalog file conformance/m3-dsdb-2026-12-06.json is not in
// this tree and must not be recreated or committed. gio trash cannot create
// the trash info file here (permission denied). Remove a rebuilt copy directly.
// Per-component tables are read from ~/.cache/m3-dsdb-cache. The index is
// ~/.cache/m3-dsdb-index.json. /tmp is scratch, not the cache.
//
// The generator owns the probes. This file only names the fixture case.
// State rows are not generated until the interaction driver lands on its own
// branch. This branch does not carry that driver.
//
// Unmounted, factory paints none of them (the spine keeps the tokens; they are
// active). All 28 md.comp.fab.surface tokens stay off the mounted rows: the
// ten rest tokens are unmounted rows, and the eighteen state tokens are held
// with the other state rows until the driver lands.
// md.comp.fab.surface:
// md.comp.fab.surface.focus.indicator.outline.offset
// md.comp.fab.surface.focus.indicator.thickness
// md.comp.fab.surface.focus.indicator.color
// md.comp.fab.surface.container.elevation
// md.comp.fab.surface.container.shadow-color
// md.comp.fab.surface.container.width
// md.comp.fab.surface.container.shape
// md.comp.fab.surface.container.height
// md.comp.fab.surface.lowered.container.color
// md.comp.fab.surface.lowered.container.elevation
// md.comp.fab.surface.lowered.focus.container.elevation
// md.comp.fab.surface.focus.container.elevation
// md.comp.fab.surface.focus.icon.color
// md.comp.fab.surface.focus.state-layer.opacity
// md.comp.fab.surface.focus.state-layer.color
// md.comp.fab.surface.lowered.hover.container.elevation
// md.comp.fab.surface.hover.icon.color
// md.comp.fab.surface.hover.state-layer.opacity
// md.comp.fab.surface.hover.state-layer.color
// md.comp.fab.surface.hover.container.elevation
// md.comp.fab.surface.icon.color
// md.comp.fab.surface.icon.size
// md.comp.fab.surface.container.color
// md.comp.fab.surface.lowered.pressed.container.elevation
// md.comp.fab.surface.pressed.icon.color
// md.comp.fab.surface.pressed.state-layer.opacity
// md.comp.fab.surface.pressed.state-layer.color
// md.comp.fab.surface.pressed.container.elevation
// md.comp.fab.branded is 24 tokens, same reason:
// md.comp.fab.branded.container.color
// md.comp.fab.branded.container.elevation
// md.comp.fab.branded.container.height
// md.comp.fab.branded.container.shadow-color
// md.comp.fab.branded.container.shape
// md.comp.fab.branded.container.width
// md.comp.fab.branded.focus.container.elevation
// md.comp.fab.branded.focus.indicator.color
// md.comp.fab.branded.focus.indicator.thickness
// md.comp.fab.branded.focus.state-layer.color
// md.comp.fab.branded.focus.state-layer.opacity
// md.comp.fab.branded.hover.container.elevation
// md.comp.fab.branded.hover.state-layer.color
// md.comp.fab.branded.hover.state-layer.opacity
// md.comp.fab.branded.icon.size
// md.comp.fab.branded.indicator.outline.offset
// md.comp.fab.branded.lowered.container.color
// md.comp.fab.branded.lowered.container.elevation
// md.comp.fab.branded.lowered.focus.container.elevation
// md.comp.fab.branded.lowered.hover.container.elevation
// md.comp.fab.branded.lowered.pressed.container.elevation
// md.comp.fab.branded.pressed.container.elevation
// md.comp.fab.branded.pressed.state-layer.color
// md.comp.fab.branded.pressed.state-layer.opacity
// Lowered rows are the lowered.* tokens inside those two sets. M3 small is
// size default, a caseFor mapping, not a generator rule. Deprecated
// colour×size sets are not in the active spine, so none are emitted.
//
// sectionFor headings are Tokens & specs · <set title> · <token name>, one
// per active token, in m3-citation-headings-bindings.ts. Checked:
// Tokens & specs · FAB - Color - Secondary · FAB secondary container color.

import { generate, propertyOf, type ComponentMap, type GeneratedRow, type Refusal } from "./m3-bindings";
import { citationSection } from "./m3-citation-headings-bindings";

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
  sectionFor: (suffix, token) => citationSection(token, propertyOf(suffix)),
};

export function fabCandidates(): { rows: GeneratedRow[]; unmounted: GeneratedRow[]; refusals: Refusal[]; skippedState: string[] } {
  // State rows stay unmounted until the interaction driver lands on its own branch.
  const generated = generate("fab", fabMap, { includeState: false });
  const rows = generated.rows.filter(row => row.case !== "");
  const unmounted = generated.rows.filter(row => row.case === "");
  if (new Set(rows.map(row => row.key)).size !== rows.length) throw new Error("Repeated FAB token row key");
  return { rows, unmounted, refusals: generated.refusals, skippedState: generated.skippedState };
}
