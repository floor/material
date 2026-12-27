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
  "row-setText": "a",
  "row-replace": "c",
  "ripple-press": "d",
};

/** Part running the batch saturation check. */
export const HEAP_BUDGET_BATCH_PART: HeapBudgetPart = "b";

export const HEAP_BUDGET_PART_ROWS: Readonly<Record<HeapBudgetPart, readonly HeapBudgetRow[]>> = {
  a: [
    { id: "loadingIndicator", component: "loading-indicator" },
    { id: "textField", component: "text-field" },
    { id: "buttonGroup", component: "button-group" },
    { id: "search", component: "search" },
    { id: "card", component: "card" },
    { id: "snackbar", component: "snackbar" },
    { id: "tooltip", component: "tooltip" },
    { id: "navigationRail", component: "navigation-rail" },
    { id: "iconButton", component: "icon-button" },
    { id: "appBar", component: "top-app-bar" },
    { id: "navigationDrawer", component: "drawer" },
  ],
  b: [
    { id: "bottomSheet", component: "bottom-sheet" },
    { id: "dialog", component: "dialog" },
    { id: "sideSheet", component: "side-sheet" },
    { id: "datepicker", component: "datepicker" },
    { id: "button", component: "button" },
    { id: "toolbar", component: "toolbar" },
  ],
  c: [
    { id: "slider", component: "slider" },
    { id: "select", component: "select" },
    { id: "chips", component: "chips" },
    { id: "timepicker", component: "timepicker" },
    { id: "list", component: "list" },
    { id: "scrollField", component: "scroll-field" },
    { id: "radios", component: "radios" },
    { id: "badge", component: "badge" },
    { id: "segmentedButton", component: "segmented-button" },
    { id: "navigationBar", component: "navigation-bar" },
    { id: "bottomAppBar", component: "bottom-app-bar" },
  ],
  d: [
    { id: "progress", component: "progress" },
    { id: "fabMenu", component: "fab-menu" },
    { id: "tabs", component: "tabs" },
    { id: "extendedFab", component: "extended-fab" },
    { id: "splitButton", component: "split-button" },
    { id: "fab", component: "fab" },
    { id: "checkbox", component: "checkbox" },
    { id: "menu", component: "menu" },
    { id: "divider", component: "divider" },
    { id: "carousel", component: "carousel" },
    { id: "switch", component: "switch" },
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
