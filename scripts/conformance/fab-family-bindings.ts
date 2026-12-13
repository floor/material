import type { Aspect, Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

// FAB, FAB menu, and Extended FAB tokens bound against M3's token tables
// (read 2026-12-06; cited in conformance/spec-values.json).
// Fab-menu list items are level 0 at rest. Their shadow colour is read on the
// hover item, where elevation 4 paints the shadow (token-tables/fab-menu.ts).
//
// In M3 Expressive, the baseline Extended FAB primary, secondary and tertiary
// sets (OnPrimaryContainer, OnSecondaryContainer, OnTertiaryContainer) were
// renamed to primary-container, secondary-container and tertiary-container,
// while new primary, secondary and tertiary tone sets (OnPrimary, OnSecondary,
// OnTertiary) were added (https://m3.material.io/components/extended-fab/specs,
// Color styles & Baseline colors, read 2026-12-13). The M3 token catalogue
// retains the pre-Expressive `.hover.` / `.focus.` icon, label-text and
// state-layer colour tokens under the legacy `primary`/`secondary`/`tertiary`
// prefixes alongside the new `.hovered.` / `.focused.` Expressive tone tokens,
// so these 18 legacy tokens bind to their renamed `*-container` cases.

type BindingRow = [
  key: string, property: string, aspect: Aspect, fixture: string,
  probe: Probe, token?: string, variant?: string, m3Token?: string,
  spec?: SpecReference,
];

const css = (part: string, style: string): Probe => ({ part, style });
const height = (part: string): Probe => ({ part, box: "height" });
const width = (part: string): Probe => ({ part, box: "width" });
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const gap = (part: string, relativeTo: string, edge: "right" | "bottom"): Probe => ({ part, relativeTo, gap: edge });

const mapRows = (rows: BindingRow[]): RowSpec[] => rows.map(
  ([key, property, aspect, fixture, probe, token, variant, m3Token, spec]): RowSpec => [
    key, property, aspect, fixture, probe, token, variant, m3Token, spec,
  ],
);

const citeExtendedFab = (token: string): SpecReference => {
  const spec = generatedTokenSpec("extended-fab", token);
  if (!spec?.value) throw new Error(`extended-fab citation missing for ${token}`);
  return spec;
};

export const fabBindings: RowSpec[] = mapRows([
  ["m3/fab/small/container/height", "Small container height", "size", "size/small/rest", height("root"), "FabSmallTokens.ContainerHeight", "small", "md.comp.fab.small.container.height"],
  ["m3/fab/small/container/width", "Small container width", "size", "size/small/rest", width("root"), "FabSmallTokens.ContainerWidth", "small", "md.comp.fab.small.container.width"],
  ["m3/fab/small/container/shape", "Small container shape", "shape", "size/small/rest", corner("root"), "FabSmallTokens.ContainerShape", "small", "md.comp.fab.small.container.shape"],
  ["m3/fab/small/icon/size", "Small icon size", "size", "size/small/rest", width("icon"), "FabSmallTokens.IconSize", "small", "md.comp.fab.small.icon.size"],
]);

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
