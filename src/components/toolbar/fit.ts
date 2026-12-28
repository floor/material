// src/components/toolbar/fit.ts
//
// The toolbar fit calculation: a pure function from item sizes and the space
// the toolbar has to the visible items, the items moved into the More menu,
// and the gap between them. No DOM, no layout reads; the factory measures and
// applies it.
//
// M3 toolbars specs (https://m3.material.io/components/toolbars/specs) give
// toolbar items a 48px slot: 4px gaps and 8px inside each end when floating,
// 16px inside each end when docked. A docked centred toolbar keeps 32px gaps
// while there is room and closes them to 4px before an action moves; a docked
// spread toolbar distributes spare space evenly, with 4px as its minimum.
// A paired FAB reserves its own size plus the 8px gap beside it. Items that
// cannot become menu rows (a field, an unnamed control, a composite) must
// stay on the bar; if they do not fit, the action strip scrolls.

/** Toolbar variant the fit is for. */
export type ToolbarFitVariant = "floating" | "docked";

/** Docked arrangement: spread across the width, or centred. */
export type ToolbarFitArrangement = "spread" | "center";

/** Main axis the toolbar lays items along. */
export type ToolbarFitOrientation = "horizontal" | "vertical";

/** One item in source order. */
export interface ToolbarFitItem {
  /** Measured size along the main axis in px (width, or height when vertical). */
  size: number;
  /**
   * The item cannot move into the More menu (a field, an unnamed control or
   * a composite): it stays on the bar and inside any scrolling strip.
   */
  mustStay?: boolean;
}

export interface ToolbarFitInput {
  /** Floating pill or docked bar. */
  variant: ToolbarFitVariant;
  /** Docked only: `spread` (default) or `center`. Floating ignores it. */
  arrangement?: ToolbarFitArrangement;
  /** Horizontal (default) or vertical. */
  orientation?: ToolbarFitOrientation;
  /**
   * Items in source order. An existing page opener, when the page shares one,
   * is included once as the last `mustStay` item with `reserveMore: false`.
   */
  items: readonly ToolbarFitItem[];
  /**
   * Main-axis extent of the space the whole toolbar may occupy in its
   * containing block: the pane width (height when vertical), including the
   * toolbar's edge margins and any paired FAB.
   */
  available: number;
  /** FAB size along the main axis when one is paired; 0 or omitted when none. */
  fab?: number;
  /** More button's main-axis size; at least one slot. Defaults to one slot. */
  more?: number;
  /**
   * Whether automatic overflow may move trailing actions and add a More
   * button. Default true. `false` (`autoOverflow: false`) keeps every item on
   * the bar and adds no More; a crowded row then scrolls.
   */
  allowOverflow?: boolean;
  /**
   * Whether a crowded bar reserves a slot for an added More button after the
   * visible items. Default true. Pass `false` when the page's own opener
   * already occupies a slot among `items` (as a `mustStay` item): trailing
   * actions still move, into that opener, and no second slot is reserved.
   */
  reserveMore?: boolean;
  /** Standard item slot along the main axis. Default 48. */
  slot?: number;
  /**
   * Window-edge margin on each side of a placed floating toolbar. Default
   * 16 horizontal and 24 vertical; docked defaults to 0. Pass 0 for an
   * unplaced floating toolbar, which has no edge margin.
   */
  margin?: number;
}

export interface ToolbarFitResult {
  /** Indices of the items kept on the bar, in source order. */
  visible: readonly number[];
  /** Indices of the items moved into the More menu, in source order. */
  overflow: readonly number[];
  /** Whether an added More button occupies one slot after the visible items. */
  more: boolean;
  /** Gap in px between adjacent slots on the bar; 0 when fewer than two slots are shown. */
  gap: number;
  /**
   * Main-axis size of the bar's content (visible slots, the added More slot
   * and the gaps), excluding the bar's end padding.
   */
  size: number;
  /** Whether the content fits the available space. */
  fits: boolean;
  /** Whether the action strip scrolls because the content does not fit. */
  scroll: boolean;
}

const DEFAULT_SLOT = 48;
const GAP_MIN = 4;
const GAP_CENTER_MAX = 32;
const FAB_GAP = 8;
const EPSILON = 1e-6;

const effective = (size: number, slot: number): number => Math.max(slot, size);

/**
 * Computes which toolbar items stay on the bar and which move into the More
 * menu at a given available space.
 *
 * When every item fits at the minimum gap, all stay and no More is shown.
 * Otherwise, with `allowOverflow` on, the bar reserves one More slot (unless
 * `reserveMore` is false) and moves trailing movable actions one by one —
 * must-stay items never move — until the row fits. If even the must-stay
 * items do not fit, every movable action is in the More menu and the result
 * asks for the action strip to scroll.
 */
export const fitToolbar = (input: ToolbarFitInput): ToolbarFitResult => {
  const { variant, items, available } = input;
  const floating = variant !== "docked";
  const vertical = input.orientation === "vertical";
  const arrangement: ToolbarFitArrangement = floating ? "spread" : (input.arrangement ?? "spread");
  const slot = input.slot ?? DEFAULT_SLOT;
  const margin = input.margin ?? (floating ? (vertical ? 24 : 16) : 0);
  const padding = floating ? 8 : 16;
  const allowOverflow = input.allowOverflow ?? true;
  const reserveMore = input.reserveMore ?? true;
  const moreSlot = effective(input.more ?? slot, slot);
  const fabReserve = input.fab !== undefined && input.fab > 0 ? input.fab + FAB_GAP : 0;

  // The bar's content (slots and gaps) has this much room after the edge
  // margins, the bar's end padding and the FAB's side plus its gap.
  const budget = available - 2 * margin - 2 * padding - fabReserve;

  const sizes = items.map((item) => effective(item.size, slot));
  const movable: number[] = [];
  items.forEach((item, index) => {
    if (!item.mustStay) movable.push(index);
  });

  const contentSize = (slotSizes: readonly number[], gap: number): number =>
    slotSizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(slotSizes.length - 1, 0);

  // The gap actually laid out when `count` slots are shown.
  const shownGap = (sumSlots: number, count: number): number => {
    if (count < 2) return 0;
    const room = (budget - sumSlots) / (count - 1);
    if (floating) return GAP_MIN;
    if (arrangement === "center") return Math.min(GAP_CENTER_MAX, Math.max(GAP_MIN, room));
    return Math.max(GAP_MIN, room);
  };

  const result = (
    visible: readonly number[],
    overflow: readonly number[],
    more: boolean,
    fullSlots: readonly number[],
  ): ToolbarFitResult => {
    const fits = contentSize(fullSlots, GAP_MIN) <= budget + EPSILON;
    const gap = fits ? shownGap(fullSlots.reduce((sum, size) => sum + size, 0), fullSlots.length) : (fullSlots.length < 2 ? 0 : GAP_MIN);
    const size = contentSize(fullSlots, gap);
    return { visible, overflow, more, gap, size, fits, scroll: !fits };
  };

  const allIndices = items.map((_, index) => index);

  // Everything fits: every item stays, no More.
  if (contentSize(sizes, GAP_MIN) <= budget + EPSILON) {
    return result(allIndices, [], false, sizes);
  }

  // Crowded, and automatic movement is off or nothing can move: keep the row
  // as it is and let the action strip scroll.
  if (!allowOverflow || movable.length === 0) {
    return result(allIndices, [], false, sizes);
  }

  // Reserve one More slot (unless the page's opener already takes one) and
  // move trailing movable actions one by one, from the end backwards, until
  // the row fits. Must-stay items always remain visible. Running sums make
  // the scan linear: pinned + the first `keep` movable actions, plus More.
  const pinned = allIndices.filter((index) => items[index]!.mustStay);
  const pinnedSum = pinned.reduce((sum, index) => sum + sizes[index]!, 0);
  const movablePrefix = [0];
  for (const index of movable) {
    movablePrefix.push(movablePrefix[movablePrefix.length - 1]! + sizes[index]!);
  }
  const slotsFor = (keep: number): number[] => {
    const kept = new Set(movable.slice(0, keep));
    const visible = allIndices.filter((index) => items[index]!.mustStay || kept.has(index));
    const visibleSlots = visible.map((index) => sizes[index]!);
    return reserveMore ? [...visibleSlots, moreSlot] : visibleSlots;
  };
  for (let keep = movable.length - 1; keep >= 0; keep--) {
    const slotCount = pinned.length + keep + (reserveMore ? 1 : 0);
    const needed = pinnedSum + movablePrefix[keep]! + (reserveMore ? moreSlot : 0)
      + GAP_MIN * Math.max(slotCount - 1, 0);
    if (needed <= budget + EPSILON) {
      const kept = new Set(movable.slice(0, keep));
      const visible = allIndices.filter((index) => items[index]!.mustStay || kept.has(index));
      const overflow = allIndices.filter((index) => !items[index]!.mustStay && !kept.has(index));
      return result(visible, overflow, reserveMore, slotsFor(keep));
    }
  }

  // The must-stay items plus More still do not fit: every movable action
  // moves to the More menu (which stays reachable), and the strip scrolls.
  const overflow = allIndices.filter((index) => !items[index]!.mustStay);
  return result(pinned, overflow, reserveMore, slotsFor(0));
};
