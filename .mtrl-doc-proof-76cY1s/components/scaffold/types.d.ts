/** The layouts a scaffold arranges its panes in. */
export type ScaffoldLayout = "list-detail" | "supporting-pane" | "split-pane" | "feed" | "single-pane";
/** Pane names across the scaffold layouts. */
export type ScaffoldPane = "list" | "detail" | "main" | "supporting" | "feed" | "primary" | "secondary" | "extra";
/** The regions around the panes. */
export type ScaffoldRegion = "top" | "bottom" | "leading" | "trailing";
/** The edges of a single pane that can hold a pane-scoped bar. */
export type ScaffoldPaneBarEdge = "top" | "bottom";
/** A declaration for a pane's top or bottom bar. */
export type ScaffoldPaneBarSlot = `${Exclude<ScaffoldPane, "extra">}-${ScaffoldPaneBarEdge}`;
/** The size class of the scaffold's frame, by its own width. */
export type ScaffoldSize = "compact" | "medium" | "expanded" | "large" | "extra-large";
/** Margin ruler density: standard (16/24 px, M3), or our compact (8/16 px) and wide (24/32 px) steps. */
export type ScaffoldMargins = "compact" | "standard" | "wide";
/** Live layout rulers cached from the scaffold's ResizeObserver (never forces layout). */
export interface ScaffoldRulers {
    readonly size: ScaffoldSize;
    readonly marginStart: number;
    readonly marginEnd: number;
    readonly spacer: number;
    readonly safeTop: number;
    readonly safeBottom: number;
    readonly safeLeft: number;
    readonly safeRight: number;
    readonly safeStart: number;
    readonly safeEnd: number;
    /** The full-width top bar's height; a bar placed in a pane does not count. */
    readonly barTop: number;
    /** The full-width bottom bar's height; a bar placed in a pane does not count. */
    readonly barBottom: number;
    readonly railEdge: number;
    readonly titleRuler: number;
    /** The frame count. */
    readonly columns: number;
    readonly panes: Readonly<Partial<Record<ScaffoldPane, {
        readonly columns: number;
        readonly width: number;
    }>>>;
}
/** Asked before `show()` or `dismiss()` changes the selected pane. */
export interface ScaffoldPaneRequest {
    /** The pane asked for */
    pane: ScaffoldPane;
    /** The pane selected now */
    from: ScaffoldPane;
    defaultPrevented: boolean;
    preventDefault: () => void;
}
/** How the scaffold treats a user-resized pane width across breakpoint changes. */
export type ScaffoldResizeMode = "persistent" | "temporary";
/** How a non-drag interaction on the drag handle toggles layout sizes. */
export type ScaffoldResizeToggle = "tap" | "double-tap" | "long-press";
/** A snap target for the drag handle: whole CSS pixels or the window-centered split. */
export type ScaffoldSnapAnchor = number | "center";
/** Reported whenever the drag handle resizes, snaps, collapses or expands a pane. */
export interface ScaffoldPaneResizeDetail {
    /** Controlled pane width in whole CSS pixels (`0` when a fixed pane is collapsed). */
    width: number;
    /** True when a fixed pane is collapsed to `0`. */
    collapsed: boolean;
    /** The snap anchor matched on commit, if any. */
    anchor: ScaffoldSnapAnchor | null;
    /** Active resize mode (`"persistent"` or `"temporary"`). */
    mode: ScaffoldResizeMode;
    /** `"drag"` during pointer movement (at most once per frame); `"commit"` on release, snap, key or toggle. */
    phase: "drag" | "commit";
}
export interface ScaffoldEvents {
    /** Before a request changes the pane. */
    panerequest: ScaffoldPaneRequest;
    /** Reports an accepted request or a width change, with width payloads captured before focus and delivered after focus and any `sizechange`. */
    panechange: {
        pane: ScaffoldPane;
        visible: ScaffoldPane[];
    };
    /** After the size class changed. */
    sizechange: {
        size: ScaffoldSize;
    };
    /** When the drag handle resizes, snaps, collapses or expands a pane. */
    paneresize: ScaffoldPaneResizeDetail;
}
export interface ScaffoldConfig {
    /** A value that is not a layout is taken as the default. */
    layout?: ScaffoldLayout;
    /** The bar above the panes, such as an app bar */
    top?: HTMLElement;
    /** The bar under the panes, such as a navigation bar */
    bottom?: HTMLElement;
    /** A rail at the leading side. */
    leading?: HTMLElement;
    /** A rail at the trailing side. */
    trailing?: HTMLElement;
    /** The content of each pane of the layout */
    panes?: Partial<Record<ScaffoldPane, HTMLElement>>;
    /** Declares pane-bar rows, including empty rows. */
    paneBars?: readonly ScaffoldPaneBarSlot[];
    /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
    alignPaneBars?: boolean;
    /** Request the optional trailing pane at extra-large, when all panes fit. */
    extraOpen?: boolean;
    /** Width of the extra pane in whole CSS pixels. */
    extraWidth?: number;
    /** Accessible name of the extra pane group. */
    extraLabel?: string;
    /** The selected pane: the one shown when only one fits. */
    pane?: ScaffoldPane;
    /** Where the supporting pane sits in `supporting-pane`. */
    supportingPosition?: "leading" | "trailing";
    /** Frame width that allows two panes, in whole CSS pixels from 1 to 10000. */
    twoPaneMinWidth?: number;
    /** Fixed pane width in whole CSS pixels from 1 to 10000. */
    fixedPaneWidth?: number;
    /** Margin ruler density. */
    margins?: ScaffoldMargins;
    /** Pad the scaffold frame by `env(safe-area-inset-*)`. */
    safeAreas?: boolean;
    /** Publish measured CSS rulers after the first ResizeObserver sample. */
    measureRulers?: boolean;
    /** App-supplied pane names. */
    labels?: Partial<Record<ScaffoldPane, string>>;
    /** Opt-in drag handle in the 24dp spacer between two panes. */
    resizable?: boolean;
    /** Whether a resized width survives breakpoint transitions. */
    resizeMode?: ScaffoldResizeMode;
    /** Initial or restored width of the controlled pane in whole CSS pixels (`0` = collapsed fixed pane). */
    paneWidth?: number;
    /** Optional snap targets (`true` uses `[360, 412, "center"]`). */
    snapAnchors?: boolean | readonly ScaffoldSnapAnchor[];
    /** Selection gesture on the drag handle that toggles layout sizes. */
    resizeToggle?: ScaffoldResizeToggle;
    /** Accessible name of the drag handle. */
    handleLabel?: string;
    /** Appended to this element when given */
    container?: HTMLElement;
    class?: string;
    componentName?: string;
}
export interface ScaffoldComponent {
    element: HTMLElement;
    getClass: (name: string) => string;
    lifecycle: {
        destroy: () => void;
    };
    /** The selected pane */
    getPane: () => ScaffoldPane;
    /** The panes on screen, in their order */
    getVisible: () => ScaffoldPane[];
    /** The frame's size class */
    getSize: () => ScaffoldSize;
    /** The cached layout rulers (never forces layout) */
    getRulers: () => ScaffoldRulers;
    /** Asks to select a pane (`panerequest`), then selects it and reports it (`panechange`). */
    show: (pane: ScaffoldPane) => boolean;
    /** Asks to select the layout's first pane, as `show()` does. */
    dismiss: () => boolean;
    /** Selects a pane with no request and no event: a value the app writes */
    setPane: (pane: ScaffoldPane) => ScaffoldComponent;
    /** Requests or closes the optional trailing pane. */
    setExtraOpen: (open: boolean) => ScaffoldComponent;
    /** Puts an element in a region, or empties the region with `null` */
    setRegion: (region: ScaffoldRegion, element: HTMLElement | null) => ScaffoldComponent;
    /** Puts a bar above or below a single pane, or removes it with `null` */
    setPaneBar: (pane: Exclude<ScaffoldPane, "extra">, edge: ScaffoldPaneBarEdge, element: HTMLElement | null) => ScaffoldComponent;
    /** Moves the supporting pane to the other side, in `supporting-pane` only. */
    setSupportingPosition: (side: "leading" | "trailing") => ScaffoldComponent;
    /** Current user-resized pane width in px (`0` when collapsed), or `null` at the layout default. */
    getPaneWidth: () => number | null;
    /** Sets a controlled pane width in px (`0` collapses a fixed pane), or `null` to return to the layout default. */
    setPaneWidth: (width: number | null) => ScaffoldComponent;
    on: <K extends keyof ScaffoldEvents>(event: K, handler: (payload: ScaffoldEvents[K]) => void) => ScaffoldComponent;
    off: <K extends keyof ScaffoldEvents>(event: K, handler: (payload: ScaffoldEvents[K]) => void) => ScaffoldComponent;
    destroy: () => void;
}
