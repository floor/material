// src: split-button M3 token table (dsdb carbon 2026-12-01_23-50-07, read 2026-12-07).
// Each row maps to its md.comp token, named in the trailing comment; values and
// citations live in conformance/spec-values.json. The page's embedded Common
// Buttons table is left to the button component's own rows.
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });
const width = (part: string): Probe => ({ part, box: "width" });

const SIZES = ["xs", "s", "m", "l", "xl"] as const;

export const splitButtonCoverageSpecs: RowSpec[] = [
  ...SIZES.flatMap((size): RowSpec[] => [
    ...(size === "m" ? [] : [[`gap/size-${size}`, "Button gap", "spacing", `filled/${size}/rest`, css("root", "columnGap"), undefined, `filled, size ${size}`] as RowSpec]), // md.comp.split-button.<set>.between-space
    [`leading-padding-start/size-${size}`, "Leading button start padding", "spacing", `filled/${size}/rest`, css("leading", "paddingLeft")], // md.comp.split-button.<set>.leading-button.leading-space
    [`leading-padding-end/size-${size}`, "Leading button end padding", "spacing", `filled/${size}/rest`, css("leading", "paddingRight")], // md.comp.split-button.<set>.leading-button.trailing-space
    [`trailing-padding-start/size-${size}`, "Trailing button start padding", "spacing", `filled/${size}/rest`, css("trailing", "paddingLeft")], // md.comp.split-button.<set>.trailing-button.leading-space
    [`trailing-padding-end/size-${size}`, "Trailing button end padding", "spacing", `filled/${size}/rest`, css("trailing", "paddingRight")], // md.comp.split-button.<set>.trailing-button.trailing-space
    ...(size === "m" ? [] : [[`trailing-icon/size-${size}`, "Trailing icon size", "size", `filled/${size}/icon rest`, width("chevron")] as RowSpec]), // md.comp.split-button.<set>.trailing-button.icon.size
    [`outer-corner/size-${size}`, "Outer corner radius", "shape", `filled/${size}/rest`, css("leading", "radiusPercent")], // md.comp.split-button.<set>.container.shape
    [`inner-corner-hovered/size-${size}`, "Hovered inner corner radius", "shape", `filled/${size}/hover (leading icon)`, css("leading", "borderTopRightRadius")], // md.comp.split-button.<set>.inner-corner.hovered.corner-size
    [`inner-corner-pressed/size-${size}`, "Pressed inner corner radius", "shape", `filled/${size}/pressed (leading icon)`, css("leading", "borderTopRightRadius")], // md.comp.split-button.<set>.inner-corner.pressed.corner-size
    [`trailing-selected-corner/size-${size}`, "Selected trailing inner corner", "shape", `selected layer/${size}`, css("trailing layer", "radiusPercent")], // md.comp.split-button.<set>.trailing-button.inner-corner.selected.corner-size
  ]),
  ["inner-corner/filled-xs/rest", "Inner corner radius", "shape", "filled/xs/rest", css("leading", "borderTopRightRadius"), "SplitButtonXSmallTokens.InnerCornerCornerSize", "filled, size xs"], // md.comp.split-button.xsmall.inner-corner.corner-size
  ["inner-corner/filled-s/rest", "Inner corner radius", "shape", "filled/s/rest", css("leading", "borderTopRightRadius"), "SplitButtonSmallTokens.InnerCornerCornerSize", "filled, size s"], // md.comp.split-button.small.inner-corner.corner-size
  ["outer-corner-size/size-xs", "Outer corner size", "shape", "filled/xs/rest", css("leading", "radiusPercent"), "SplitButtonXSmallTokens.OuterCornerCornerSizePercent", "filled, size xs"], // md.comp.split-button.xsmall.outer-corner.corner-size
];
