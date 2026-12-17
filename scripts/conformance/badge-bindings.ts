import type { Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

// Badge font-family token bound against M3's badge token table
// (read 2026-12-06; cited in conformance/spec-values.json).
// md.comp.badge.large.label-text.type resolves to null in M3 and stays unbound.

const css = (part: string, style: string): Probe => ({ part, style });

export const badgeBindings: RowSpec[] = [
  [
    "m3/badge/large/label-text/font",
    "Large badge label text font",
    "typography",
    "large/base/light",
    css("badge", "fontFamily"),
    undefined,
    "large",
    "md.comp.badge.large.label-text.font",
  ],
  [
    "m3/badge/large/label-text/size",
    "Label text size",
    "typography",
    "large/base/light",
    css("badge", "fontSize"),
    "BadgeTokens.LargeLabelTextFont",
    undefined,
    "md.comp.badge.large.label-text.size",
    generatedTokenSpec("badge", "md.comp.badge.large.label-text.size"),
  ],
];
