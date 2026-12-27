// scripts/heap-budget-parts.ts
//
// The heap-budgets browser check is split into four parts, each in its own CI
// group so no job runs the whole 39-row set. Every COMPONENT_BUDGETS row is in
// exactly one part, and the event and batch checks (which mount buttons) live
// with the part that owns the button row. The CI selector uses the same
// partition so a component PR runs only the part holding its row.

export type HeapBudgetPart = "a" | "b" | "c" | "d";

export interface HeapBudgetRow {
  /** The report component id in COMPONENT_BUDGETS. */
  readonly id: string;
  /** The component folder under src/components and its manifest. */
  readonly component: string;
}

export const HEAP_BUDGET_PARTS: readonly HeapBudgetPart[] = ["a", "b", "c", "d"];

/** Parts running the per-event checks; each kind runs in exactly one part. */
export const HEAP_BUDGET_EVENT_PARTS: Readonly<Record<string, HeapBudgetPart>> = {
  "ripple-press": "a",
  "row-setText": "a",
  "row-replace": "a",
};

/** Part running the batch saturation check. */
export const HEAP_BUDGET_BATCH_PART: HeapBudgetPart = "a";

export const HEAP_BUDGET_PART_ROWS: Readonly<Record<HeapBudgetPart, readonly HeapBudgetRow[]>> = {
  a: [
    { id: "loadingIndicator", component: "loading-indicator" },
    { id: "chips", component: "chips" },
    { id: "timepicker", component: "timepicker" },
    { id: "fab", component: "fab" },
    { id: "tooltip", component: "tooltip" },
    { id: "badge", component: "badge" },
    { id: "divider", component: "divider" },
    { id: "switch", component: "switch" },
    { id: "button", component: "button" },
    { id: "sideSheet", component: "side-sheet" },
  ],
  b: [
    { id: "slider", component: "slider" },
    { id: "tabs", component: "tabs" },
    { id: "search", component: "search" },
    { id: "list", component: "list" },
    { id: "checkbox", component: "checkbox" },
    { id: "navigationRail", component: "navigation-rail" },
    { id: "appBar", component: "top-app-bar" },
    { id: "navigationDrawer", component: "drawer" },
    { id: "datepicker", component: "datepicker" },
  ],
  c: [
    { id: "progress", component: "progress" },
    { id: "textField", component: "text-field" },
    { id: "buttonGroup", component: "button-group" },
    { id: "splitButton", component: "split-button" },
    { id: "snackbar", component: "snackbar" },
    { id: "radios", component: "radios" },
    { id: "segmentedButton", component: "segmented-button" },
    { id: "carousel", component: "carousel" },
    { id: "bottomAppBar", component: "bottom-app-bar" },
    { id: "dialog", component: "dialog" },
  ],
  d: [
    { id: "fabMenu", component: "fab-menu" },
    { id: "select", component: "select" },
    { id: "extendedFab", component: "extended-fab" },
    { id: "card", component: "card" },
    { id: "scrollField", component: "scroll-field" },
    { id: "menu", component: "menu" },
    { id: "iconButton", component: "icon-button" },
    { id: "navigationBar", component: "navigation-bar" },
    { id: "toolbar", component: "toolbar" },
    { id: "bottomSheet", component: "bottom-sheet" },
  ],
};

export const isHeapBudgetPart = (value: string | undefined): value is HeapBudgetPart =>
  value !== undefined && (HEAP_BUDGET_PARTS as readonly string[]).includes(value);

export const heapBudgetCheck = (part: HeapBudgetPart): string => `heap-budgets:check:${part}`;

export const HEAP_BUDGET_CHECKS: readonly string[] = HEAP_BUDGET_PARTS.map(heapBudgetCheck);

export const heapBudgetRowsFor = (part: HeapBudgetPart): readonly string[] =>
  HEAP_BUDGET_PART_ROWS[part].map((row) => row.id);

export const heapBudgetComponentsFor = (part: HeapBudgetPart): readonly string[] =>
  HEAP_BUDGET_PART_ROWS[part].map((row) => row.component);

export const heapBudgetPartOfRow = (id: string): HeapBudgetPart | undefined =>
  HEAP_BUDGET_PARTS.find((part) => HEAP_BUDGET_PART_ROWS[part].some((row) => row.id === id));

export const heapBudgetPartOfComponent = (component: string): HeapBudgetPart | undefined =>
  HEAP_BUDGET_PARTS.find((part) => HEAP_BUDGET_PART_ROWS[part].some((row) => row.component === component));
