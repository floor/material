import type { Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const spec = (token: string) => generatedTokenSpec("side-sheet", token);

export const sideSheetCoverageSpecs: RowSpec[] = [
  [
    "m3/sheet/side/docked/divider/color",
    "Docked divider colour",
    "colour",
    "standard/ltr/end/light",
    css("surface", "borderInlineStartColor"),
    undefined,
    "standard",
    "md.comp.sheet.side.docked.divider.color",
    spec("md.comp.sheet.side.docked.divider.color"),
  ],
];
