import { SUPPORTING_POSITIONS } from "./controller.js";
import { type PaneWidths } from "./pane-widths.js";
import type { ScaffoldEvents, ScaffoldLayout, ScaffoldMargins, ScaffoldPane, ScaffoldPaneRequest, ScaffoldPaneResizeDetail, ScaffoldResizeMode, ScaffoldResizeToggle, ScaffoldRulers, ScaffoldSize, ScaffoldSnapAnchor } from "./types.js";
type Side = (typeof SUPPORTING_POSITIONS)[number];
/** The host fills the box it is given; the tree inside does the rest. */
export declare const SCAFFOLD_HOST_STYLES = ":host{display:block;block-size:100%;min-block-size:0}";
/** What the tree is made from: the host's attributes, by name. */
export interface ScaffoldTreeOptions {
    layout?: string | null;
    pane?: string | null;
    supportingPosition?: string | null;
    /** The name of a pane for assistive technology, by pane. */
    labels?: Partial<Record<ScaffoldPane, string | null>>;
    widths?: PaneWidths;
    resizable?: boolean;
    paneWidth?: number;
    handleLabel?: string | null;
    margins?: string | null;
    safeAreas?: boolean;
    /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
    alignPaneBars?: boolean;
    /** Only the pane-bar slots to emit in this tree. */
    paneBars?: ReadonlySet<string>;
    extraOpen?: boolean;
    extraWidth?: number;
    /** Optional breakpoint-driven navigation swap (`"auto"`). */
    navigation?: string | null;
}
/** The scaffold's shadow tree as markup: the regions and the panes of the layout, each with its slot, in the order they are on screen. */
export declare const scaffoldTree: (options?: ScaffoldTreeOptions) => string;
/** The rule that puts an app bar in the `top` region in the flow, so the panes start under it: the bar lies over its container otherwise. */
export declare const scaffoldPageRules: (prefix?: string, paneBars?: string | readonly string[]) => string;
/** The request before the selected pane changes: cancelable. */
export type ScaffoldPaneRequestEvent = CustomEvent<{
    pane: ScaffoldPane;
    from: ScaffoldPane;
}>;
export type ScaffoldPaneChangeEvent = CustomEvent<{
    pane: ScaffoldPane;
    visible: ScaffoldPane[];
}>;
export type ScaffoldSizeChangeEvent = CustomEvent<{
    size: ScaffoldSize;
}>;
export type ScaffoldPaneResizeEvent = CustomEvent<ScaffoldPaneResizeDetail>;
export interface ScaffoldElement extends HTMLElement {
    /** The layout, reflected by the `layout` attribute. */
    layout: ScaffoldLayout;
    /** The selected pane. */
    pane: ScaffoldPane;
    /** The side of the supporting pane. */
    supportingPosition: Side;
    /** The optional frame threshold in CSS pixels. */
    twoPaneMinWidth: number | undefined;
    /** The optional fixed pane width in CSS pixels. */
    fixedPaneWidth: number | undefined;
    /** Whether the drag handle is enabled. */
    resizable: boolean;
    /** Persistent or temporary resize mode. */
    resizeMode: ScaffoldResizeMode;
    /** Controlled pane width in CSS pixels (`0` when collapsed). */
    paneWidth: number | undefined;
    /** Snap anchors (`true`, `false`, or array of pixel widths / `"center"`). */
    snapAnchors: boolean | readonly ScaffoldSnapAnchor[] | undefined;
    /** Gesture that toggles layout sizes on the handle. */
    resizeToggle: ScaffoldResizeToggle;
    /** Accessible name of the drag handle. */
    handleLabel: string | undefined;
    /** Request the optional trailing pane when the extra-large scaffold has room. */
    extraOpen: boolean;
    /** Width of the extra pane in CSS pixels. */
    extraWidth: number | undefined;
    /** Margin ruler density: `"compact"`, `"standard"` (default), or `"wide"`. */
    margins: ScaffoldMargins;
    /** Pad the scaffold frame by `env(safe-area-inset-*)`. */
    safeAreas: boolean;
    /** Publish measured CSS rulers after upgrade, for example `var(--mtrl-scaffold-rail-edge, 0px)`. */
    measureRulers: boolean;
    /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
    alignPaneBars: boolean;
    /** Declared pane-bar rows, reflected as a space-separated `pane-bars` attribute. */
    paneBars: readonly string[];
    /** Optional breakpoint-driven navigation swap (`"auto"`). */
    navigation: "auto" | null;
    /** The size class of the frame; also the `size` attribute, which the element writes. */
    readonly size: ScaffoldSize;
    /** The panes shown, in the order they are on screen. */
    readonly visible: ScaffoldPane[];
    /** Cached layout rulers from the scaffold's ResizeObserver (never forces layout). */
    readonly rulers: ScaffoldRulers;
    /** Asks (`panerequest`, cancelable), then shows the pane; true when the scaffold changed it. */
    show: (pane: ScaffoldPane) => boolean;
    /** Asks, then shows the layout's first pane. */
    dismiss: () => boolean;
    /** Current user-resized pane width in px (`0` when collapsed), or `null` at default. */
    getPaneWidth: () => number | null;
    /** Programmatically sets or resets (`null`) the controlled pane width. */
    setPaneWidth: (width: number | null) => void;
}
/** What an adapter reads of the element: the attributes an app writes, `pane` as the one live property (its attribute is its default), the events and the slots. */
export declare const scaffoldSpec: {
    readonly name: "scaffold";
    readonly model: "pane";
    readonly attributes: {
        readonly layout: {
            readonly type: "string";
        };
        readonly pane: {
            readonly type: "string";
        };
        readonly "supporting-position": {
            readonly type: "string";
        };
        readonly "two-pane-min-width": {
            readonly type: "number";
        };
        readonly "fixed-pane-width": {
            readonly type: "number";
        };
        readonly resizable: {
            readonly type: "boolean";
        };
        readonly "resize-mode": {
            readonly type: "string";
        };
        readonly "pane-width": {
            readonly type: "number";
        };
        readonly "snap-anchors": {
            readonly type: "string";
        };
        readonly "resize-toggle": {
            readonly type: "string";
        };
        readonly "handle-label": {
            readonly type: "string";
        };
        readonly "align-pane-bars": {
            readonly type: "boolean";
        };
        /** Declare a bar to render it before upgrade. */
        readonly "pane-bars": {
            readonly type: "tokens";
        };
        readonly "extra-open": {
            readonly type: "boolean";
        };
        readonly "extra-width": {
            readonly type: "number";
        };
        readonly "extra-label": {
            readonly type: "string";
        };
        readonly margins: {
            readonly type: "string";
        };
        readonly "safe-areas": {
            readonly type: "boolean";
        };
        /** Measured CSS rulers become available after upgrade. */
        readonly "measure-rulers": {
            readonly type: "boolean";
        };
        /** Optional breakpoint-driven navigation swap (`"auto"`). */
        readonly navigation: {
            readonly type: "string";
        };
        readonly "list-label": {
            readonly type: "string";
        };
        readonly "detail-label": {
            readonly type: "string";
        };
        readonly "main-label": {
            readonly type: "string";
        };
        readonly "supporting-label": {
            readonly type: "string";
        };
        readonly "feed-label": {
            readonly type: "string";
        };
        readonly "primary-label": {
            readonly type: "string";
        };
        readonly "secondary-label": {
            readonly type: "string";
        };
    };
    readonly properties: {
        readonly pane: {};
    };
    readonly events: {
        readonly panerequest: {
            detail: (payload: never) => Pick<ScaffoldPaneRequest, "pane" | "from">;
        };
        readonly panechange: {
            detail: (payload: never) => ScaffoldEvents["panechange"];
        };
        readonly sizechange: {
            detail: (payload: never) => ScaffoldEvents["sizechange"];
        };
        readonly paneresize: {
            detail: (payload: never) => ScaffoldPaneResizeDetail;
        };
    };
    readonly slots: readonly [
        "leading",
        "top",
        "trailing",
        "bottom",
        "list",
        "detail",
        "main",
        "supporting",
        "feed",
        "primary",
        "secondary",
        "extra",
        "list-top",
        "list-bottom",
        "detail-top",
        "detail-bottom",
        "main-top",
        "main-bottom",
        "supporting-top",
        "supporting-bottom",
        "feed-top",
        "feed-bottom",
        "primary-top",
        "primary-bottom",
        "secondary-top",
        "secondary-bottom"
    ];
};
/** Registers `<m-scaffold>` (or with another prefix); a repeated call is a no-op. */
export declare const defineScaffold: (options?: {
    prefix?: string;
}) => string;
export {};
