import { chipCaseId, chipCoverageSpecs, chipExtraCases } from "../chips-coverage-bindings";
import type { ComponentTables, TokenMatch, TokenState } from "../token-tables";

const kinds = ["assist", "filter", "input", "suggestion"] as const;
const interactions = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"],
  ["pressed", "pressed"], ["disabled", "disabled"], ["dragged", "dragged"],
] as const satisfies readonly (readonly [TokenState, string])[];
const scopes = [undefined, "with-icon", "with-leading-icon", "with-trailing-icon", "with-avatar"] as const;
type ChipScope = (typeof scopes)[number];
const scopedCases: ComponentTables["cases"] = [];
const mountedCases = new Set([
  ...chipExtraCases.map(({ id }) => id),
  ...kinds.flatMap(kind => interactions.filter(([, state]) => state !== "dragged").map(([, state]) => `${kind}/${state}`)),
  "filter/selected/rest", "filter/selected/focus", "filter/selected/disabled",
  "input/selected/rest", "input/selected/disabled",
  "assist/icon/rest", "filter/icon/rest", "filter/icon/selected/rest", "filter/icons/rest",
  "input/icon/rest", "input/avatar/rest", "input/trailing/rest", "suggestion/icon/rest",
]);

function sharedKind(scope: ChipScope, toggle: TokenMatch["toggle"]) {
  if (scope === "with-avatar" || scope === "with-trailing-icon") return "input";
  if (toggle) return "filter";
  return "assist";
}

for (const kind of kinds) {
  const group = `${kind}-chip`;
  const selectable = kind === "filter" || kind === "input";
  // A filter or input chip is selected or unselected. A token with no toggle is not that unselected fixture.
  const toggles = selectable ? (["unselected", "selected"] as const) : [undefined];
  for (const toggle of toggles) {
    for (const [state, interaction] of interactions) {
      for (const scope of scopes) {
        const flags = {
          kind, state: interaction, selected: toggle === "selected",
          icon: scope === "with-icon" || scope === "with-leading-icon" || (kind === "filter" && scope === "with-trailing-icon"),
          trailing: scope === "with-trailing-icon", avatar: scope === "with-avatar",
        };
        for (const variant of ["flat", "elevated"] as const) {
          const fixtureCase = chipCaseId({ ...flags, elevated: variant === "elevated" });
          if (!mountedCases.has(fixtureCase)) continue;
          const match: TokenMatch = { group, scope, toggle, state, variant };
          scopedCases.push({ match, fixtureCase });
          if (kind === sharedKind(scope, toggle)) scopedCases.push({ match: { ...match, group: "chips" }, fixtureCase });
        }
      }
    }
  }
}

// These no-toggle citations are safe on the default unselected fixture: disabled
// paint is shared, and the input chip references agree with the unselected set
// for the other states listed here.
const iconColourCases = [
  ["filter", "with-leading-icon", "leading-icon.color", ["disabled"]],
  ["filter", "with-trailing-icon", "trailing-icon.color", ["disabled"]],
  ["input", "with-leading-icon", "leading-icon.color", ["rest", "disabled", "dragged"]],
  ["input", "with-trailing-icon", "trailing-icon.color", ["rest", "disabled", "hover", "focus-visible", "pressed"]],
] as const satisfies readonly (readonly [(typeof kinds)[number], ChipScope, string, readonly TokenState[]])[];

for (const [kind, scope, property, allowed] of iconColourCases) {
  for (const [state] of interactions) {
    if (!(allowed as readonly TokenState[]).includes(state)) continue;
    const source = scopedCases.find(({ match }) => match.group === `${kind}-chip` && match.scope === scope
      && match.variant === "flat" && match.toggle === "unselected" && match.state === state);
    if (!source) throw new Error(`chips: missing ${kind} ${scope} ${state} case`);
    scopedCases.push({ match: { ...source.match, toggle: undefined }, fixtureCase: source.fixtureCase, properties: [property] });
  }
}

// The input chip's no-toggle layer colour and opacity have the same reference
// as its explicit unselected tokens. The selected layer has its own cases.
const layerProperties = ["state-layer.color", "state-layer.opacity"] as const;
const inputLayerCases = scopedCases.filter(({ match }) => match.group === "input-chip" && match.variant === "flat"
  && match.toggle === "unselected" && !match.scope && match.state !== "rest" && match.state !== "disabled");
scopedCases.push(...inputLayerCases.map(({ match, fixtureCase }) => ({
  match: { ...match, toggle: undefined }, fixtureCase, properties: layerProperties,
})));

const scopedIconColour = /\.with-(leading|trailing)-icon\.(?:[a-z-]+\.)*\1-icon\.(?:(?:un)?selected\.)?color$/;
const approved: Record<string, string> = {};
for (const [key, property] of chipCoverageSpecs) {
  const token = / · (md\.comp\.[a-z0-9.-]+)$/.exec(property)?.[1];
  // These legacy rows lack an exported catalogue ID. Bind the colour tokens
  // separately so their exact names and references survive the export.
  if (token && !scopedIconColour.test(token) && !/\.state-layer\.(?:color|opacity)$/.test(token)) {
    approved[token] ??= `chips/${key}`;
  }
}
for (const kind of kinds) {
  approved[`md.comp.${kind}-chip.container.height`] = `chips/container-height/${kind}`;
  approved[`md.comp.${kind}-chip.container.shape`] = `chips/container-corner/${kind}`;
}

export default {
  parts: {
    container: "chip",
    "label-text": "label",
    icon: "leading icon",
    "icon.size": "leading glyph",
    "leading-icon": "leading icon",
    "leading-icon.size": "leading glyph",
    "trailing-icon": "trailing icon",
    avatar: "avatar",
    "state-layer": "chip ::after",
    "pressed.state-layer": "ripple",
    "indicator.color": "action",
    "indicator.thickness": "action",
    "indicator.outline.offset": "action",
  },
  propertyAliases: {
    "outline.color": "css-outline.color",
    "outline.width": "css-outline.width",
    "outline.opacity": "css-outline.opacity",
    "label-text.type": "label-text",
    "indicator.offset": "indicator.outline.offset",
  },
  cases: [
    ...(["filter", "input"] as const).map(kind => ({
      match: { group: `${kind}-chip`, variant: "flat" },
      onlyProperties: ["size", "weight", "line-height", "tracking"].map(metric => `label-text.${metric}`),
      fixtureCase: `${kind}/rest`,
    })),
    ...scopedCases,
  ],
  approved,
  manual: [
    ...["hover", "focus", "pressed"].map(state => ({
      suffix: `md.comp.input-chip.with-leading-icon.${state}.leading-icon.color`,
      reason: "The no-toggle reference is OnSurfaceVariant. Both explicit toggle references specify Primary for this interaction.",
    })),
    { suffix: "md.comp.input-chip.with-trailing-icon.dragged.trailing-icon.color", reason: "The no-toggle reference is OnSurfaceVariant. Both explicit dragged toggle references specify Primary." },
    { suffix: "md.comp.chips.unselected.state-layer.color", reason: "At rest the state layer is transparent; the fixture only paints its token role during interaction." },
    { suffix: "md.comp.chips.selected.state-layer.color", reason: "At rest the state layer is transparent; the fixture only paints its token role during interaction." },
    ...["selected.outline.width", "filter.elevated.unselected.outline.width"].map(suffix => ({
      suffix,
      reason: "The catalogue's DIPS entry has no numeric magnitude.",
    })),
    { suffix: "md.comp.filter-chip.container.shadow-color", reason: "The flat resting filter chip has no painted shadow to sample." },
    { suffix: "container.surface-tint-layer.color", reason: "The fixture uses tonal container surfaces without a standalone surface-tint layer." },
    { suffix: "md.comp.chips.label-text", reason: "Composite typescale role already covered by approved chips/shared-label and individual chip label-text metric tokens." },
    { suffix: "md.comp.chips.label-text.type", reason: "Composite typescale role already covered by approved chips/shared-label and individual chip label-text metric tokens." },
  ],
} satisfies ComponentTables;
