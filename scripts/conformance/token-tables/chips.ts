import { chipCaseId, chipCoverageSpecs, chipExtraCases } from "../chips-coverage";
import type { ComponentTables, TokenMatch, TokenState } from "../token-tables";

const kinds = ["assist", "filter", "input", "suggestion"] as const;
const interactions = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"],
  ["pressed", "pressed"], ["disabled", "disabled"], ["dragged", "dragged"],
] as const satisfies readonly (readonly [TokenState, string])[];
const scopedCases: ComponentTables["cases"] = [];
const extraIds = new Set(chipExtraCases.map(({ id }) => id));

for (const kind of kinds) {
  const group = `${kind}-chip`;
  const selectable = kind === "filter" || kind === "input";
  const toggles = selectable ? ([undefined, "unselected", "selected"] as const) : [undefined];
  for (const toggle of toggles) {
    for (const [state, interaction] of interactions) {
      const match: TokenMatch = { group, toggle, state };
      const flags = { kind, state: interaction, selected: toggle === "selected" };
      const fixtureCase = chipCaseId(flags);
      const builtIn = interaction !== "dragged" && (toggle !== "selected"
        || interaction === "rest" || interaction === "disabled" || (kind === "filter" && interaction === "focus"));
      if (builtIn || extraIds.has(fixtureCase)) scopedCases.push({ match, fixtureCase });

      const elevated = chipCaseId({ ...flags, elevated: true });
      if (extraIds.has(elevated)) {
        scopedCases.push({ match: { ...match, variant: "elevated" }, fixtureCase: elevated });
      }
    }
  }
}

const approved: Record<string, string> = {};
for (const [key, property] of chipCoverageSpecs) {
  const token = / · (md\.comp\.[a-z0-9.-]+)$/.exec(property)?.[1];
  if (token) approved[token] ??= `chips/${key}`;
}
for (const kind of kinds) {
  approved[`md.comp.${kind}-chip.container.height`] = `chips/container-height/${kind}`;
  approved[`md.comp.${kind}-chip.container.shape`] = `chips/container-corner/${kind}`;
}

export default {
  parts: {
    container: "chip",
    "label-text": "label",
    "state-layer": "chip ::after",
    "pressed.state-layer": "ripple",
    "indicator.color": "action",
    "indicator.thickness": "action",
    "indicator.outline.offset": "action",
  },
  // These cases require the token's family (for example assist-chip) to survive parsing.
  cases: scopedCases,
  approved,
  manual: [
    { suffix: "outline.color", reason: "Chip outlines are CSS outlines. The shared outline probe reads border paint." },
    { suffix: "outline.width", reason: "Chip outlines are CSS outlines. The shared outline probe reads border width." },
    { suffix: "outline.opacity", reason: "Chip outline opacity is encoded in the CSS outline paint." },
  ],
} satisfies ComponentTables;
