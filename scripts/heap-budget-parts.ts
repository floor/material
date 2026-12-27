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
    { id: "tabs", component: "tabs" },
    { id: "menu", component: "menu" },
    { id: "splitButton", component: "split-button" },
    { id: "search", component: "search" },
    { id: "bottomAppBar", component: "bottom-app-bar" },
    { id: "card", component: "card" },
    { id: "fab", component: "fab" },
    { id: "navigationBar", component: "navigation-bar" },
    { id: "button", component: "button" },
    { id: "dialog", component: "dialog" },
  ],
  b: [
    { id: "chips", component: "chips" },
    { id: "textField", component: "text-field" },
    { id: "progress", component: "progress" },
    { id: "switch", component: "switch" },
    { id: "appBar", component: "top-app-bar" },
    { id: "sideSheet", component: "side-sheet" },
    { id: "bottomSheet", component: "bottom-sheet" },
  ],
  c: [
    { id: "radios", component: "radios" },
    { id: "fabMenu", component: "fab-menu" },
    { id: "toolbar", component: "toolbar" },
    { id: "slider", component: "slider" },
    { id: "iconButton", component: "icon-button" },
    { id: "timepicker", component: "timepicker" },
    { id: "segmentedButton", component: "segmented-button" },
    { id: "navigationRail", component: "navigation-rail" },
    { id: "checkbox", component: "checkbox" },
    { id: "snackbar", component: "snackbar" },
    { id: "badge", component: "badge" },
  ],
  d: [
    { id: "buttonGroup", component: "button-group" },
    { id: "list", component: "list" },
    { id: "select", component: "select" },
    { id: "loadingIndicator", component: "loading-indicator" },
    { id: "extendedFab", component: "extended-fab" },
    { id: "scrollField", component: "scroll-field" },
    { id: "carousel", component: "carousel" },
    { id: "navigationDrawer", component: "drawer" },
    { id: "tooltip", component: "tooltip" },
    { id: "datepicker", component: "datepicker" },
    { id: "divider", component: "divider" },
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
