import type { Aspect, Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

// FAB, FAB menu, and Extended FAB tokens bound against M3's token tables
// (read 2026-12-06; cited in conformance/spec-values.json).
// Fab-menu list items are level 0 at rest. Their shadow colour is read on the
// hover item, where elevation 4 paints the shadow (token-tables/fab-menu.ts).
//
// In M3 Expressive, the baseline FAB and Extended FAB primary, secondary and
// tertiary sets (OnPrimaryContainer, OnSecondaryContainer, OnTertiaryContainer)
// were renamed to primary-container, secondary-container and tertiary-container,
// while new primary, secondary and tertiary tone sets (OnPrimary, OnSecondary,
// OnTertiary) were added (https://m3.material.io/components/floating-action-button/specs
// and https://m3.material.io/components/extended-fab/specs, read 2026-12-13).
// The M3 token catalogue retains the pre-Expressive `.hover.` / `.focus.` icon,
// label-text and state-layer colour tokens under the legacy `primary`/`secondary`/
// `tertiary` prefixes alongside the new `.hovered.` / `.focused.` Expressive tone
// tokens, so these legacy tokens bind to their renamed `*-container` cases.

type BindingRow = [
  key: string, property: string, aspect: Aspect, fixture: string,
  probe: Probe, token?: string, variant?: string, m3Token?: string,
  spec?: SpecReference,
];

const css = (part: string, style: string): Probe => ({ part, style });
const gap = (part: string, relativeTo: string, edge: "right" | "bottom"): Probe => ({ part, relativeTo, gap: edge });

const mapRows = (rows: BindingRow[]): RowSpec[] => rows.map(
  ([key, property, aspect, fixture, probe, token, variant, m3Token, spec]): RowSpec => [
    key, property, aspect, fixture, probe, token, variant, m3Token, spec,
  ],
);

const fabLegacyContainerColours = ["primary", "secondary", "tertiary"] as const;

const fabLegacyStates = ["hover", "focus"] as const;

const fabLegacyParts = [
  ["icon", "Icon color", css("icon", "color")],
  ["state-layer", "State layer color", css("state layer", "backgroundColor")],
] as const;

const citeFab = (token: string): SpecReference => {
  const spec = generatedTokenSpec("fab", token);
  if (!spec?.value) throw new Error(`fab citation missing for ${token}`);
  return spec;
};

const citeExtendedFab = (token: string): SpecReference => {
  const spec = generatedTokenSpec("extended-fab", token);
  if (!spec?.value) throw new Error(`extended-fab citation missing for ${token}`);
  return spec;
};

export const fabBindings: RowSpec[] = mapRows(
  fabLegacyContainerColours.flatMap(colour =>
    fabLegacyStates.flatMap(state =>
      fabLegacyParts.map(([part, property, probe]): BindingRow => {
        const m3Token = `md.comp.fab.${colour}.${state}.${part}.color`;
        return [
          `m3/fab/${colour}/${state}/${part}/color`,
          property,
          "colour",
          `${colour}-container/default/${state}`,
          probe,
          undefined,
          `${colour}-container`,
          m3Token,
          citeFab(m3Token),
        ];
      }),
    ),
  ),
);

export const fabMenuBindings: RowSpec[] = mapRows([
  ["m3/fab-menu/close-button/between-space", "Close button between space", "spacing", "primary/open", gap("fab", "list", "bottom"), "FabMenuBaselineTokens.CloseButtonBetweenSpace", undefined, "md.comp.fab-menu.close-button.between-space"],
]);

const extendedFabLegacyColours = ["primary", "secondary", "tertiary"] as const;
const extendedFabLegacyStates = ["hover", "focus"] as const;
const extendedFabLegacyParts = [
  ["icon", "Icon color", css("icon", "color")],
  ["label-text", "Label text color", css("text", "color")],
  ["state-layer", "State layer color", css("state layer", "backgroundColor")],
] as const;

export const extendedFabBindings: RowSpec[] = mapRows(
  extendedFabLegacyColours.flatMap(colour =>
    extendedFabLegacyStates.flatMap(state =>
      extendedFabLegacyParts.map(([part, property, probe]): BindingRow => {
        const m3Token = `md.comp.extended-fab.${colour}.${state}.${part}.color`;
        return [
          `m3/extended-fab/${colour}/${state}/${part}/color`,
          property,
          "colour",
          `${colour}-container/small/${state}`,
          probe,
          undefined,
          `${colour}-container`,
          m3Token,
          citeExtendedFab(m3Token),
        ];
      }),
    ),
  ),
);
