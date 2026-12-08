// scripts/conformance/entries.ts
const components = [
  "badge", "bottom-app-bar", "bottom-sheet", "button", "button-group", "card", "carousel",
  "checkbox", "chips", "date-picker", "dialog", "divider", "extended-fab", "fab", "fab-menu",
  "icon-button", "list", "loading-indicator", "menu", "navigation-bar", "navigation-drawer",
  "navigation-rail", "progress", "radio", "scroll-field", "search", "segmented-button", "select", "side-sheet", "slider",
  "snackbar", "split-button", "switch", "tabs", "text-field", "time-picker", "toolbar", "tooltip", "top-app-bar",
] as const;

// The audit names for the two pickers are hyphenated. Their filenames predate them.
export const entries: ReadonlyMap<string, string> = new Map(components.map(component => [
  component,
  component === "date-picker" ? "datepicker" : component === "time-picker" ? "timepicker" : component,
]));
