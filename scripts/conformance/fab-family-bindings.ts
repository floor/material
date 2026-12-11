import type { Aspect, Probe, RowSpec } from "./matrix-types";

// FAB, FAB menu, and Extended FAB tokens bound against M3's token tables
// (read 2026-12-06; cited in conformance/spec-values.json).
// Fab-menu list items are level 0 at rest. Their shadow colour is read on the
// hover item, where elevation 4 paints the shadow (token-tables/fab-menu.ts).

type BindingRow = [
  key: string, property: string, aspect: Aspect, fixture: string,
  probe: Probe, token?: string, variant?: string, m3Token?: string,
];

const css = (part: string, style: string): Probe => ({ part, style });
const height = (part: string): Probe => ({ part, box: "height" });
const width = (part: string): Probe => ({ part, box: "width" });
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const gap = (part: string, relativeTo: string, edge: "right" | "bottom"): Probe => ({ part, relativeTo, gap: edge });

const mapRows = (rows: BindingRow[]): RowSpec[] => rows.map(
  ([key, property, aspect, fixture, probe, token, variant, m3Token]): RowSpec => [
    key, property, aspect, fixture, probe, token, variant, m3Token,
  ],
);

export const fabBindings: RowSpec[] = mapRows([
  ["m3/fab/container/shape", "Container shape", "shape", "primary-container/default/rest", corner("root"), "FabBaselineTokens.ContainerShape", undefined, "md.comp.fab.container.shape"],
  ["m3/fab/small/container/height", "Small container height", "size", "size/small/rest", height("root"), "FabSmallTokens.ContainerHeight", "small", "md.comp.fab.small.container.height"],
  ["m3/fab/small/container/width", "Small container width", "size", "size/small/rest", width("root"), "FabSmallTokens.ContainerWidth", "small", "md.comp.fab.small.container.width"],
  ["m3/fab/small/container/shape", "Small container shape", "shape", "size/small/rest", corner("root"), "FabSmallTokens.ContainerShape", "small", "md.comp.fab.small.container.shape"],
  ["m3/fab/small/icon/size", "Small icon size", "size", "size/small/rest", width("icon"), "FabSmallTokens.IconSize", "small", "md.comp.fab.small.icon.size"],
]);

export const fabMenuBindings: RowSpec[] = mapRows([
  ["m3/fab-menu/close-button/between-space", "Close button between space", "spacing", "primary/open", gap("fab", "list", "bottom"), "FabMenuBaselineTokens.CloseButtonBetweenSpace", undefined, "md.comp.fab-menu.close-button.between-space"],
]);

export const extendedFabBindings: RowSpec[] = mapRows([
  ["m3/extended-fab/label-text", "Label typography", "typography", "size/small/rest", css("text", "fontSize"), "ExtendedFabPrimaryTokens.LabelTextFont", undefined, "md.comp.extended-fab.label-text"],
]);
