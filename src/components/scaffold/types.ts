// src/components/scaffold/types.ts
import type { Breakpoint } from "../../core/layout/breakpoints";
import type { LayoutDefinition } from "./layouts";

/** The layouts a scaffold arranges its panes in. */
export type ScaffoldLayout = "list-detail" | "supporting-pane" | "split-pane" | "feed" | "single-pane";

/** Pane names across the scaffold layouts. */
export type ScaffoldPane = "list" | "detail" | "main" | "supporting" | "feed" | "primary" | "secondary" | "extra";

/** The regions around the panes. Top and bottom rails sit between the bars and the panes. */
export type ScaffoldRegion = "top" | "bottom" | "leading" | "trailing" | "top-rail" | "bottom-rail";

/** The edges of a single pane that can hold a pane-scoped bar. */
export type ScaffoldPaneBarEdge = "top" | "bottom";

/** A declaration for a pane's top or bottom bar. */
export type ScaffoldPaneBarSlot<Pane extends string = ScaffoldPane> = `${Exclude<Pane, "extra">}-${ScaffoldPaneBarEdge}`;

/** The size class of the scaffold's frame, by its own width. */
export type ScaffoldSize = Breakpoint;

/** Margin ruler density: standard (16/24 px, M3), or our compact (8/16 px) and wide (24/32 px) steps. */
export type ScaffoldMargins = "compact" | "standard" | "wide";

/** Live layout rulers cached from the scaffold's ResizeObserver (never forces layout). */
export interface ScaffoldRulers<Pane extends string = ScaffoldPane, Extra extends "extra" = "extra"> {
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
  /** The frame count. Its CSS counterpart, `--mtrl-scaffold-columns`, resolves inside the layout regions. */
  readonly columns: number;
  readonly panes: Readonly<Partial<Record<Pane | Extra, { readonly columns: number; readonly width: number }>>>;
}

/**
 * Asked before `show()` or `dismiss()` changes the selected pane. Prevented,
 * nothing changes: neither the pane nor focus.
 */
export interface ScaffoldPaneRequest<Pane extends string = ScaffoldPane> {
  /** The pane asked for */
  pane: Pane;
  /** The pane selected now */
  from: Pane;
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

export interface ScaffoldEvents<Pane extends string = ScaffoldPane, Extra extends "extra" = "extra"> {
  /** Before a request changes the pane. Cancelable. */
  panerequest: ScaffoldPaneRequest<Pane>;
  /**
   * Reports an accepted request or a width change, with width payloads
   * captured before focus and delivered after focus and any `sizechange`.
   *
   * A callback may change the live layout before the width event arrives.
   * An accepted `show()` during focus or `sizechange` reports synchronously
   * before the pending width report. Getters read the live layout.
   * The observer can coalesce a resize and its reversal in one task.
   * A `setPane()` write is silent.
   */
  panechange: { pane: Pane; visible: (Pane | Extra)[] };
  /** After the size class changed. */
  sizechange: { size: ScaffoldSize };
  /** When the drag handle resizes, snaps, collapses or expands a pane. */
  paneresize: ScaffoldPaneResizeDetail;
}

export interface ScaffoldConfig<Pane extends string = ScaffoldPane, Extra extends "extra" = "extra"> {
  /** A preset name or a definition from `defineLayout()`. @default "list-detail" */
  layout?: ScaffoldLayout | LayoutDefinition<Pane>;
  /** The bar above the panes, such as an app bar */
  top?: HTMLElement;
  /** The bar under the panes, such as a navigation bar */
  bottom?: HTMLElement;
  /** A rail at the leading side. Not rendered under 600px. */
  leading?: HTMLElement;
  /** A rail at the trailing side. Not rendered under 600px. */
  trailing?: HTMLElement;
  /**
   * A control strip in the top rail region, between the top bar and the panes:
   * a toolbar, a chat input or a FAB (M3 scaffold rails).
   */
  topRail?: HTMLElement;
  /** A control strip in the bottom rail region, between the panes and the bottom bar: a toolbar, a chat input or a FAB. */
  bottomRail?: HTMLElement;
  /** The content of each pane of the layout */
  panes?: Partial<Record<NoInfer<Pane> | Extra, HTMLElement>>;
  /** Declares pane-bar rows, including empty rows. Fill them with `setPaneBar`. */
  paneBars?: readonly ScaffoldPaneBarSlot<NoInfer<Pane>>[];
  /** Aligns all panes to the pane-bar rows even when only one pane has a bar. @default false */
  alignPaneBars?: boolean;
  /** Request the optional trailing pane at extra-large, when all panes fit. @default false */
  extraOpen?: boolean;
  /** Width of the extra pane in whole CSS pixels. CSS may override it with `--mtrl-scaffold-extra-width`. @default 400 */
  extraWidth?: number;
  /** Accessible name of the extra pane group. @default "Side sheet" */
  extraLabel?: string;
  /** The selected pane shown when only one fits. Defaults to the definition's `home`. */
  pane?: NoInfer<Pane>;
  /** Where the supporting pane sits in `supporting-pane`. @default "trailing" */
  supportingPosition?: "leading" | "trailing";
  /** Preset frame width that allows two panes, in whole CSS pixels from 1 to 10000. @default 840 (600 for `split-pane`) */
  twoPaneMinWidth?: number;
  /** Preset fixed width in whole CSS pixels from 1 to 10000. Defaults to 360 or 412 by frame size. */
  fixedPaneWidth?: number;
  /** Margin ruler density. @default "standard" */
  margins?: ScaffoldMargins;
  /** Pad the scaffold frame by `env(safe-area-inset-*)`. @default false */
  safeAreas?: boolean;
  /** Stack panes that cannot fit side by side, unless their definition specifies `adapt`. Defaults to false. */
  reflow?: boolean;
  /** Publish measured CSS rulers after the first ResizeObserver sample. Use `var(--mtrl-scaffold-rail-edge, 0px)` before that. */
  measureRulers?: boolean;
  /** App-supplied pane names. The single pane has no default name. */
  labels?: Partial<Record<NoInfer<Pane> | Extra, string>>;
  /** Opt-in drag handle in the 24dp spacer between two panes. @default false */
  resizable?: boolean;
  /** Whether a resized width survives breakpoint transitions. The library stores nothing. @default "persistent" */
  resizeMode?: ScaffoldResizeMode;
  /** Initial or restored width of the controlled pane in whole CSS pixels (`0` = collapsed fixed pane). */
  paneWidth?: number;
  /** Optional snap targets (`true` uses `[360, 412, "center"]`). */
  snapAnchors?: boolean | readonly ScaffoldSnapAnchor[];
  /** Selection gesture on the drag handle that toggles layout sizes. @default "tap" */
  resizeToggle?: ScaffoldResizeToggle;
  /** Accessible name of the drag handle. @default "Resize panes" */
  handleLabel?: string;
  /** Appended to this element when given */
  container?: HTMLElement;
  class?: string;
  componentName?: string;
}

export interface ScaffoldComponent<Pane extends string = ScaffoldPane, Extra extends "extra" = "extra"> {
  element: HTMLElement;
  getClass: (name: string) => string;
  lifecycle: { destroy: () => void };
  /** The selected pane */
  getPane: () => Pane;
  /** The panes on screen, in their order */
  getVisible: () => (Pane | Extra)[];
  /** The frame's size class */
  getSize: () => ScaffoldSize;
  /** The cached layout rulers (never forces layout) */
  getRulers: () => ScaffoldRulers<Pane, Extra>;
  /**
   * Asks to select a pane (`panerequest`), then selects it and reports it
   * (`panechange`). True when the scaffold changed the pane itself.
   */
  show: (pane: Pane) => boolean;
  /** Asks to select the definition's `home` as `show()` does. */
  dismiss: () => boolean;
  /** Selects a pane with no request and no event: a value the app writes */
  setPane: (pane: Pane) => ScaffoldComponent<Pane, Extra>;
  /** Requests or closes the optional trailing pane. */
  setExtraOpen: (open: boolean) => ScaffoldComponent<Pane, Extra>;
  /** Puts an element in a region, or empties the region with `null` */
  setRegion: (region: ScaffoldRegion, element: HTMLElement | null) => ScaffoldComponent<Pane, Extra>;
  /** Puts a bar above or below a single pane, or removes it with `null` */
  setPaneBar: (pane: Exclude<Pane, "extra">, edge: ScaffoldPaneBarEdge, element: HTMLElement | null) => ScaffoldComponent<Pane, Extra>;
  /**
   * Moves the supporting pane to the other side, in `supporting-pane` only.
   * The panes keep their content, their scroll and the focus inside them.
   */
  setSupportingPosition: (side: "leading" | "trailing") => ScaffoldComponent<Pane, Extra>;
  /** Current user-resized pane width in px (`0` when collapsed), or `null` at the layout default. */
  getPaneWidth: () => number | null;
  /** Sets a controlled pane width in px (`0` collapses a fixed pane), or `null` to return to the layout default. */
  setPaneWidth: (width: number | null) => ScaffoldComponent<Pane, Extra>;
  on: <K extends keyof ScaffoldEvents<Pane, Extra>>(event: K, handler: (payload: ScaffoldEvents<Pane, Extra>[K]) => void) => ScaffoldComponent<Pane, Extra>;
  off: <K extends keyof ScaffoldEvents<Pane, Extra>>(event: K, handler: (payload: ScaffoldEvents<Pane, Extra>[K]) => void) => ScaffoldComponent<Pane, Extra>;
  destroy: () => void;
}
