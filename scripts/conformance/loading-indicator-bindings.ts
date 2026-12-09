import { pinnedRows } from "./pinned-token-bindings";

// The contained active indicator is the same bitmap canvas as the default
// indicator, so its colour stays a declared gap and has no row here. The
// active-indicator size token is the drawn inner mark; the canvas box is the
// 48px wrapper, so that row is absent.
export const loadingIndicatorTailSpecs = pinnedRows("loading-indicator", [
  ["md.comp.loading-indicator.contained.container.color", "Contained container tone", "colour", "contained/indeterminate/light", { part: "root", style: "backgroundColor" }, "contained"],
]);
