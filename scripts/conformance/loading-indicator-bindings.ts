import type { Probe, RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const colour = (part: string): Probe => ({ part, style: "backgroundColor" });
const canvasReading = (property: string): Probe => ({ part: "canvas", style: `--conformance-${property}` });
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
  [
    "m3/loading-indicator/container/shape",
    "Container shape",
    "shape",
    "default/indeterminate/light",
    {
      part: "root",
      style: "borderTopLeftRadius",
      corners: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"],
    },
    "LoadingIndicatorTokens.ContainerShape",
    "default",
    "md.comp.loading-indicator.container.shape",
    spec("md.comp.loading-indicator.container.shape"),
  ],
  [
    "m3/loading-indicator/active-indicator/color",
    "Active indicator colour",
    "colour",
    "default/value-0.5/light",
    canvasReading("activeColor"),
    "LoadingIndicatorTokens.ActiveIndicatorColor",
    "default",
    "md.comp.loading-indicator.active-indicator.color",
    spec("md.comp.loading-indicator.active-indicator.color"),
  ],
  [
    "m3/loading-indicator/active-indicator/size",
    "Active indicator size",
    "size",
    "default/value-0/light",
    canvasReading("activeSize"),
    "LoadingIndicatorTokens.ActiveSize",
    "default",
    "md.comp.loading-indicator.active-indicator.size",
    spec("md.comp.loading-indicator.active-indicator.size"),
  ],
  [
    "m3/loading-indicator/contained/active-indicator/color",
    "Contained active indicator colour",
    "colour",
    "contained/value-0.5/light",
    canvasReading("activeColor"),
    "LoadingIndicatorTokens.ContainedActiveColor",
    "contained",
    "md.comp.loading-indicator.contained.active-indicator.color",
    spec("md.comp.loading-indicator.contained.active-indicator.color"),
  ],
];
