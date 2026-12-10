import type { Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const colour = (part: string): Probe => ({ part, style: "backgroundColor" });
const spec = (token: string) => generatedTokenSpec("loading-indicator", token);

export const loadingIndicatorCoverageSpecs: RowSpec[] = [
  [
    "m3/loading-indicator/contained/container/color",
    "Contained container colour",
    "colour",
    "contained/indeterminate/light",
    colour("root"),
    "LoadingIndicatorTokens.ContainedContainerColor",
    "contained",
    "md.comp.loading-indicator.contained.container.color",
    spec("md.comp.loading-indicator.contained.container.color"),
  ],
];
