// button-group-m3-bindings.ts — case ids for the button-group active-spine rows.
//
// Pressed inner corners use the existing connected pressed cases (the default
// shape is round). Selected inner corners use a round selected case at every
// size. container.shape and between-space stay unmounted: both rules read
// `root`, and on a connected group the outer corner, the inner corner and the
// gap between buttons are three different parts.

import { generate, type ComponentMap, type GeneratedRow, type Refusal } from "./m3-bindings";

const sizes: Record<string, string> = { xsmall: "xs", small: "s", medium: "m", large: "l", xlarge: "xl" };

export function buttonGroupCase(suffix: string, tokenSet: string | null): string {
  const parsed = /^md\.comp\.button-group\.(connected|standard)\.(xsmall|small|medium|large|xlarge)$/.exec(tokenSet ?? "");
  if (!parsed) return "";
  const [, kind, name] = parsed;
  const size = sizes[name]!;
  if (suffix === "between-space" || suffix === "container.shape") return "";
  if (suffix === "pressed.inner-corner.corner-size") return `connected/${size}/pressed (middle)`;
  if (suffix === "selected.inner-corner.corner-size") return `connected/round/${size}/selected (middle)`;
  if (suffix === "inner-corner.corner-size") return `connected/round/${size}/rest`;
  if (kind === "connected") return `connected/round/${size}/rest`;
  return `standard/${size}/rest`;
}

const buttonGroupMap: ComponentMap = {
  fixture: "button-group",
  id: "button-group",
  caseFor: buttonGroupCase,
  // The inner corner and the button height are on the middle button.
  parts: { root: "middle", label: "middle", icon: "middle", paint: "middle" },
  keyFor: (_suffix, token) => token.token.slice("md.comp.button-group.".length).replaceAll(".", "-"),
};

export function buttonGroupCandidates(): { rows: GeneratedRow[]; unmounted: GeneratedRow[]; refusals: Refusal[] } {
  const generated = generate("button-group", buttonGroupMap, { includeState: true });
  const rows = generated.rows.filter(row => row.case !== "");
  const unmounted = generated.rows.filter(row => row.case === "");
  if (new Set(rows.map(row => row.key)).size !== rows.length) throw new Error("Repeated button-group token row key");
  return { rows, unmounted, refusals: generated.refusals };
}
