import type { ScaffoldLayout, ScaffoldMargins, ScaffoldPane, ScaffoldRegion, ScaffoldRulers, ScaffoldSize } from "./types.js";
/** Where the supporting pane can sit. */
export declare const SUPPORTING_POSITIONS: readonly [
    "leading",
    "trailing"
];
/** Margin density options. */
export declare const MARGINS: readonly [
    "compact",
    "standard",
    "wide"
];
export declare const marginsOf: (value: string | null | undefined) => ScaffoldMargins;
/** The panes of each layout, the first one first: the pane `dismiss()` returns to. */
export declare const PANES: Record<ScaffoldLayout, ScaffoldPane[]>;
/** A pane's default name for assistive technology: "List", "Detail", "Main", "Supporting", "Feed". */
export declare const paneLabel: (layout: ScaffoldLayout, pane: ScaffoldPane, label?: string | null) => string | null;
export declare const labelPane: (cell: HTMLElement, label: string | null) => void;
/** The panes of a layout in the order they are in the document and on screen. */
export declare const paneOrder: (layout: ScaffoldLayout, side: "leading" | "trailing") => ScaffoldPane[];
export declare const readFit: (style: CSSStyleDeclaration) => boolean;
export declare const readExtra: (style: CSSStyleDeclaration) => boolean;
/** The nodes of a scaffold the controller works on, whoever made them. */
export interface ScaffoldTree {
    /** Carries `data-layout`, `data-pane` and `data-supporting`. */
    root: HTMLElement;
    /** The query container of the fit, inside the margins. */
    panes: HTMLElement;
    grid: HTMLElement;
    /** The element the queries style: its size changes with the size class and the fit. */
    state: HTMLElement;
    cells: Map<ScaffoldPane, HTMLElement>;
    /** Optional region elements observed on the same ResizeObserver for bar/rail rulers. */
    regions?: Partial<Record<ScaffoldRegion, HTMLElement>>;
}
/** What differs between a tree the factory built and one an element adopted. */
export interface ScaffoldOwner {
    /** Whether a pane has anything in it. */
    filled: (pane: ScaffoldPane) => boolean;
    /** Whether anything stands beside the panes: a leading or a trailing region. */
    beside: () => boolean;
    /** Asks before the selected pane changes; false refuses. */
    ask: (pane: ScaffoldPane, from: ScaffoldPane) => boolean;
    /** The selected pane is now this one: told when it is committed, before focus moves and whether or not anything is reported. */
    selected?: (pane: ScaffoldPane) => void;
    /** The size class is now this one, the first layout's included: told the same way. */
    sized?: (size: ScaffoldSize) => void;
    /** A report: what was sampled when the change was seen. */
    changed: (pane: ScaffoldPane, visible: ScaffoldPane[]) => void;
    resized: (size: ScaffoldSize) => void;
}
export interface ScaffoldController {
    getPane: () => ScaffoldPane;
    getVisible: () => ScaffoldPane[];
    getSize: () => ScaffoldSize;
    getRulers: () => ScaffoldRulers;
    setMeasureRulers: (enabled: boolean) => void;
    setExtraOpen: (open: boolean) => void;
    observeExtra: (cell: HTMLElement) => void;
    observeRegion: (region: ScaffoldRegion, element: HTMLElement | null) => void;
    show: (pane: ScaffoldPane) => boolean;
    dismiss: () => boolean;
    /** Writes the selected pane without asking and without an event. */
    setPane: (pane: ScaffoldPane) => void;
    setSupportingPosition: (side: "leading" | "trailing") => void;
    destroy: () => void;
}
/** The selected pane, the requests to change it, focus when a pane stops being rendered, and what the width reports: everything a scaffold does once its tree exists. */
export declare const createController: (tree: ScaffoldTree, layout: ScaffoldLayout, start: {
    pane?: ScaffoldPane;
    supporting?: "leading" | "trailing";
    measureRulers?: boolean;
}, owner: ScaffoldOwner) => ScaffoldController;
