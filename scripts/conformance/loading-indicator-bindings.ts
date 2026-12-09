import { pinnedRows } from "./pinned-token-bindings";

// The contained active indicator is the same bitmap canvas as the default
// indicator, so its colour stays a declared gap and has no row here.
export const loadingIndicatorTailSpecs = pinnedRows("loading-indicator", [
  ["md.comp.loading-indicator.active-indicator.size", "Active indicator size", "size", "default/indeterminate/light", { part: "canvas", box: "width" }],
  ["md.comp.loading-indicator.contained.container.color", "Contained container tone", "colour", "contained/indeterminate/light", { part: "root", style: "backgroundColor" }, "contained"],
]);
