// src/components/carousel/engine/geometry.ts
//
// Where the strip can stop and where each slide is drawn, for a container, a
// number of slides and a layout. The keylines and the strategy are the
// carousel's own and take the real number of slides, so the strip ends where
// native scrolling ends: the last slide flush with the trailing edge. A strip
// without ends keeps the interior keylines from end to end.

import type { CarouselConfig, CarouselVariant } from "../types";
import { CAROUSEL_DEFAULTS, CAROUSEL_VARIANTS } from "../constants";
import {
  type KeylineList,
  type KeylineRules,
  multiBrowseKeylines,
  heroKeylines,
  cappedKeylines,
  fullScreenKeylines,
  focalCount,
} from "../keylines";
import {
  type Strategy,
  createStrategy,
  keylinesForScrollOffset,
  snapPositionOffset,
  maxScrollOffset,
  placeItemInto,
} from "../strategy";
import { finiteStops, endlessStops, modulo, type Stops } from "../../../core/scroll/track";

/** Slides mounted beyond the last one that can show, on each side. */
const OVERSCAN = 4;

export interface LayoutOptions {
  config: CarouselConfig;
  variant: CarouselVariant;
  gap: number;
  padding: number;
  /** Size of the container along the axis */
  size: number;
  count: number;
  reduced: boolean;
  /** Without ends, when there are slides enough for none to show twice */
  loop?: boolean;
  /**
   * One layout width per slide. Set only for an uncontained carousel that
   * gives an item its own width. Absent, every item shares `itemWidth`.
   */
  widths?: readonly number[];
}

export interface Placement {
  start: number;
  inset: number;
  fade: number;
  /** Too far out to be reached: hidden, as in native scrolling */
  offscreen: boolean;
  /** This slide's layout width, when it is not the shared item size */
  size?: number;
}

export interface Layout {
  period?: number;
  itemSize: number;
  stops: Stops;
  /**
   * The occurrences to mount, inclusive: the slides of a strip with ends, and
   * of one without every integer stands for a slide, modulo their number.
   */
  range: (position: number) => [first: number, last: number];
  /** Places occurrences for a position: called once per frame */
  place: (position: number) => (occurrence: number, out: Placement) => void;
}

const keylinesFor = ({ config, variant, gap, size, count, reduced }: LayoutOptions, capPreview = false): KeylineList => {
  const rules: KeylineRules = {
    minSmallSize: config.minSmallItemWidth ?? CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH,
    maxSmallSize: config.maxSmallItemWidth ?? CAROUSEL_DEFAULTS.MAX_SMALL_ITEM_WIDTH,
    anchorSize: CAROUSEL_DEFAULTS.ANCHOR_SIZE,
    mediumLargeThreshold: CAROUSEL_DEFAULTS.MEDIUM_LARGE_THRESHOLD,
  };
  if (variant === CAROUSEL_VARIANTS.FULL_SCREEN) return fullScreenKeylines(size, gap, rules);
  const hero = variant.startsWith("hero");
  const preferred = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
  if (reduced) return cappedKeylines(size, hero ? Math.min(config.itemWidth ?? size, size) : preferred, gap, rules, capPreview);
  return hero
    ? heroKeylines(size, config.itemWidth ?? null, gap, count, variant === CAROUSEL_VARIANTS.HERO_CENTER, rules)
    : multiBrowseKeylines(size, preferred, gap, count, rules);
};

/** Whole numbers strictly between two, with as many more on each side as `count` slides allow. */
const between = (low: number, high: number, count: number): [number, number] => {
  const [first, last] = [Math.floor(low + 1e-6) + 1, Math.ceil(high - 1e-6) - 1];
  const more = Math.max(0, Math.min(OVERSCAN, Math.floor((count - (last - first + 1)) / 2)));
  return [first - more, last + more];
};

/**
 * An uncontained strip whose slides do not share a width. Stops sit on each
 * slide's own leading edge. The motion that follows a stop is unchanged.
 */
const uncontainedWidths = ({ config, gap, padding, size, count, loop }: LayoutOptions, widths: readonly number[]): Layout => {
  const trailing = config.padding ?? 0;
  const offsets = new Array<number>(count);
  let cursor = 0;
  let widest = 0;
  for (let i = 0; i < count; i++) {
    offsets[i] = cursor;
    const width = widths[i] ?? 0;
    if (width > widest) widest = width;
    cursor += width + gap;
  }
  const content = cursor - gap;
  const period = content + gap;
  const end = Math.max(0, padding + content + trailing - size);
  const endless = !!loop && count > 1 && period >= size + widest;
  const pitch = period / count;
  const originOf = (occurrence: number): number => {
    if (!endless) {
      if (occurrence >= 0 && occurrence < count) return offsets[occurrence]!;
      if (occurrence < 0) return occurrence * ((widths[0] ?? 0) + gap);
      const last = count - 1;
      return offsets[last]! + (occurrence - last) * ((widths[last] ?? 0) + gap);
    }
    return Math.floor(occurrence / count) * period + offsets[modulo(occurrence, count)]!;
  };
  const widthOf = (occurrence: number): number =>
    widths[endless ? modulo(occurrence, count) : Math.min(count - 1, Math.max(0, occurrence))]!;
  const stopBeforeVar = (position: number): number => {
    let best = -Infinity;
    for (let i = 0; i < count; i++) {
      const turn = Math.floor((position - offsets[i]!) / period + 1e-9);
      const stop = turn * period + offsets[i]!;
      if (stop <= position + 1e-6 && stop > best) best = stop;
    }
    return Number.isFinite(best) ? best : 0;
  };
  const stopNext = (stop: number, way: number): number | undefined => {
    if (way === 0) return stop;
    let best: number | undefined;
    let occurrence = 0;
    for (let i = 0; i < count; i++) {
      const base = offsets[i]!;
      const turn = Math.floor((stop - base) / period);
      for (let step = -1; step <= 2; step++) {
        const lap = turn + step;
        const candidate = lap * period + base;
        if (way > 0
          ? candidate > stop + 1e-6 && (best === undefined || candidate < best)
          : candidate < stop - 1e-6 && (best === undefined || candidate > best)) {
          best = candidate;
          occurrence = lap * count + i;
        }
      }
    }
    // The nearest candidate accounts for the first step. Use its occurrence
    // for the remaining steps so a wrap follows the signed direction.
    return best === undefined ? undefined : originOf(occurrence + way - Math.sign(way));
  };
  const finite = (): Stops => finiteStops(
    Array.from({ length: count }, (_, i) => i === count - 1 ? end : Math.min(offsets[i]!, end)),
    end,
    pitch,
  );
  const around = (position: number): [number, number] => {
    const lead = position - padding;
    const trail = lead + size;
    const turnOf = (at: number): number => endless ? Math.floor(at / period) : 0;
    // One period before the leading edge through the period that holds the trailing edge.
    // A negative lead is the previous period; stopping at that period misses the slides in view.
    const from = endless ? (turnOf(lead) - 1) * count : 0;
    const to = endless ? (turnOf(trail - 1e-6) + 1) * count : count;
    const hits: number[] = [];
    for (let occurrence = from; occurrence < to; occurrence++) {
      const start = originOf(occurrence);
      const width = widthOf(occurrence);
      if (start + width < lead || start > trail) continue;
      hits.push(occurrence);
    }
    if (hits.length === 0) {
      const turn = turnOf(position);
      return endless ? [turn * count, turn * count + count - 1] : [0, Math.max(0, count - 1)];
    }
    // One record per item. A contiguous span longer than `count` repeats an index, and the
    // later write is the copy a period away.
    let anchor = hits[0]!;
    let bestOverlap = -1;
    for (const occurrence of hits) {
      const start = originOf(occurrence);
      const overlap = Math.min(start + widthOf(occurrence), trail) - Math.max(start, lead);
      if (overlap > bestOverlap) { bestOverlap = overlap; anchor = occurrence; }
    }
    let first = anchor;
    let last = anchor;
    const nearby = hits.filter((occurrence) => Math.abs(occurrence - anchor) < count)
      .sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor));
    for (const occurrence of nearby) {
      const nextFirst = Math.min(first, occurrence);
      const nextLast = Math.max(last, occurrence);
      if (nextLast - nextFirst + 1 <= count) { first = nextFirst; last = nextLast; }
    }
    const room = count - (last - first + 1);
    const more = Math.min(OVERSCAN, Math.floor(room / 2));
    return [first - more, last + more];
  };
  return {
    itemSize: widest,
    period: endless ? period : undefined,
    stops: endless ? {
      bounds: null,
      of: (index, near) => {
        const base = offsets[modulo(index, count)]!;
        return Math.round((near - base) / period) * period + base;
      },
      indexAt: (stop) => {
        const within = modulo(stop, period);
        let index = 0;
        let best = Infinity;
        for (let i = 0; i < count; i++) {
          const distance = Math.abs(offsets[i]! - within);
          if (distance < best) { best = distance; index = i; }
        }
        return index;
      },
      nearest: (position) => {
        let best = offsets[0]!;
        let bestDistance = Infinity;
        for (let i = 0; i < count; i++) {
          const stop = Math.round((position - offsets[i]!) / period) * period + offsets[i]!;
          const distance = Math.abs(stop - position);
          if (distance < bestDistance) { best = stop; bestDistance = distance; }
        }
        return best;
      },
      before: stopBeforeVar,
      next: stopNext,
      ahead: (position, way, travel) => {
        const steps = Math.max(1, Math.trunc(travel / pitch));
        let stop = stopBeforeVar(position);
        const delta = way > 0 ? steps : 1 - steps;
        const direction = delta >= 0 ? 1 : -1;
        for (let n = 0; n < Math.abs(delta); n++) stop = stopNext(stop, direction) ?? stop;
        return stop;
      },
    } : finite(),
    range: around,
    place: (position) => (occurrence, out) => {
      out.start = padding + originOf(occurrence) - position;
      out.inset = 0;
      out.fade = 1;
      out.offscreen = false;
      out.size = widthOf(occurrence);
    },
  };
};

/** One size for every slide, running off the trailing edge and back. */
const uncontained = ({ config, gap, padding, size, count, loop }: LayoutOptions): Layout => {
  const itemSize = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
  const pitch = itemSize + gap;
  const endless = !!loop && count * pitch >= size + itemSize;
  // The uncontained default pads the start only. Explicit padding stays symmetric.
  const end = Math.max(0, padding + count * pitch + (config.padding ?? 0) - gap - size);
  const snaps = (): number[] => Array.from({ length: count }, (_, i) => i === count - 1 ? end : Math.min(i * pitch, end));
  return {
    itemSize,
    stops: endless ? endlessStops(count, pitch) : finiteStops(snaps(), end, pitch),
    range: (position) => endless
      ? between((position - padding - itemSize) / pitch, (position - padding + size) / pitch, count)
      : [Math.floor((position - padding) / pitch) - OVERSCAN, Math.floor((position - padding + size) / pitch) + OVERSCAN],
    place: (position) => (occurrence, out) => {
      out.start = padding + occurrence * pitch - position;
      out.inset = 0;
      out.fade = 1;
      out.offscreen = false;
    },
  };
};

/**
 * Where a slide can show, as the centres it would have if every slide were
 * large: between the outermost keylines, which are outside the container. Past
 * one that is not, the slides drift on at a share of their pitch, and their
 * slivers show until they have left.
 */
const extent = (keylines: KeylineList, size: number): [lead: number, trail: number] => {
  const first = keylines[0]!;
  const last = keylines[keylines.length - 1]!;
  const drift = (room: number, by: number): number => by > 0 ? Math.max(0, room) * by : 0;
  return [
    first.unadjustedOffset - drift(first.offset + first.size / 2, first.size),
    last.unadjustedOffset + drift(size - last.offset + last.size / 2, last.size),
  ];
};

const contained = (options: LayoutOptions, keylines: KeylineList): Layout | null => {
  const { variant, gap, size, count, loop } = options;
  const alignTrailingFocal = options.reduced && variant === CAROUSEL_VARIANTS.MULTI_BROWSE &&
    (options.config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH) === CAROUSEL_DEFAULTS.ITEM_WIDTH &&
    gap === CAROUSEL_DEFAULTS.GAP && count > focalCount(keylines);
  // The 16dp sits on the scroller, on both sides at every scroll position.
  // Passing it in here would shift only the end the strip is near.
  const strategy: Strategy = createStrategy(keylines, size, gap, 0, 0, alignTrailingFocal);
  if (!strategy.valid) return null;
  const { itemSize, defaultKeylines } = strategy;
  const pitch = itemSize + strategy.gap;
  // With as many slides as there are pitches where they show, none shows twice.
  const [from, to] = extent(defaultKeylines, size);
  const endless = !!loop && count >= Math.ceil((to - from) / pitch - 1e-6);
  const snapOffset = (index: number): number => snapPositionOffset(strategy, index, count);
  // Without ends there is no first or last slide for the keylines to shift to.
  const atStart = endless ? -Math.round(defaultKeylines.find((k) => k.isFocal)!.unadjustedOffset - itemSize / 2) : -snapOffset(0);
  const finite = (): Stops => {
    const raw = Array.from({ length: count }, (_, i) => i * pitch - snapOffset(i) - atStart);
    const end = Math.max(0, raw[count - 1] ?? 0);
    // The last slide's stop is the end of the strip. An item still short of
    // that end keeps its own stop: rounding the focal offset must not copy
    // the previous one. Only the end is shared.
    // https://m3.material.io/components/carousel/specs
    let previous = Number.NEGATIVE_INFINITY;
    return finiteStops(raw.map((snap) => {
      const capped = Math.min(end, snap);
      if (variant !== CAROUSEL_VARIANTS.MULTI_BROWSE) return capped;
      if (capped >= end - 1e-4) {
        previous = end;
        return end;
      }
      const value = capped <= previous + 1 ? Math.min(end, previous + 2) : capped;
      previous = value;
      return value;
    }), end, pitch);
  };
  const maxOffset = maxScrollOffset(strategy, count);
  const fadeRange = strategy.maxItemSize - strategy.minItemSize;
  const minSmall = Math.min(options.config.minSmallItemWidth ?? CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH, itemSize);
  const isContained = variant !== CAROUSEL_VARIANTS.UNCONTAINED && variant !== CAROUSEL_VARIANTS.FULL_SCREEN;
  const scratch: KeylineList = [];
  const keylinesAt = (offset: number): KeylineList =>
    endless ? defaultKeylines : keylinesForScrollOffset(strategy, offset, maxOffset, false, scratch);
  const out = { size: 0, center: 0 };
  return {
    itemSize,
    period: endless ? count * pitch : undefined,
    stops: endless ? endlessStops(count, pitch) : finite(),
    range: (position) => {
      const [lead, trail] = extent(keylinesAt(position + atStart), size);
      const offset = position + atStart - itemSize / 2;
      return endless
        ? between((offset + lead) / pitch, (offset + trail) / pitch, count)
        : [Math.floor((offset + lead) / pitch) - OVERSCAN, Math.ceil((offset + trail) / pitch) + OVERSCAN];
    },
    place: (position) => {
      const offset = position + atStart;
      const keylines = keylinesAt(offset);
      return (occurrence, placement) => {
        placeItemInto(strategy, keylines, occurrence, offset, out);
        const keyline = Math.max(0, Math.min(itemSize, out.size));
        let visible = keyline;
        let center = out.center;
        // Keep the minimum also while the band is wholly outside the content
        // box: releasing it at the moment the band crosses the outer edge
        // would jump the box back inward, a reversal on retargeted motion
        // (check-carousel-click-retarget). The widened box then touches the
        // content edge continuously as it leaves.
        const outsideOrClipped = !(center - keyline / 2 >= 0 && center + keyline / 2 <= size);
        if (!options.reduced && isContained && visible < minSmall && outsideOrClipped) {
          // The anchor keyline narrows an edge item below the small-item
          // minimum before it leaves the container. Keep the item at that
          // minimum and move its box outward, away from the container's
          // interior: the box slides past the clipped edge, so the part seen
          // grows and shrinks continuously from zero (#1871).
          // https://m3.material.io/components/carousel/guidelines
          const grow = minSmall - visible;
          center += center > size / 2 ? grow / 2 : -grow / 2;
          visible = minSmall;
        }
        placement.start = center - itemSize / 2;
        placement.inset = Math.max(0, (itemSize - visible) / 2);
        placement.fade = fadeRange > 0 ? Math.min(1, Math.max(0, (visible - strategy.minItemSize) / fadeRange)) : 1;
        const lead = center - visible / 2;
        const trail = center + visible / 2;
        // An item outside the content box sits in the 16dp padding (which the
        // scroller clips only at its outer border box). Hide it while it stays
        // in the accessibility tree so nothing paints inside the padding. A
        // contained edge item is hidden only once its box no longer touches
        // the content box: it is clipped by the container's edge, never
        // hidden and shown while a pixel of it remains (#1871).
        // https://m3.material.io/components/carousel/specs
        placement.offscreen = variant === CAROUSEL_VARIANTS.FULL_SCREEN
          ? trail < -itemSize || lead > size + itemSize
          : isContained
            ? trail <= 0 || lead >= size
            : trail <= 0.5 || lead >= size - 0.5;
      };
    },
  };
};

const landsAtTrailingInset = (layout: Layout | null, { size, count }: LayoutOptions): boolean => {
  const end = layout?.stops.bounds?.[1];
  if (!layout || !end || end <= 0) return false;
  const last: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
  layout.place(end)(count - 1, last);
  // The content box is already inside the container padding, so the last item ends on it.
  const trail = size - (last.start + layout.itemSize - last.inset);
  return !last.offscreen && Math.abs(trail) <= 0.5;
};

/**
 * Reduced-motion hero / centred hero: all items keep one uniform size with no
 * parallax or expansion on scroll, and the next item is partially shown and
 * clipped by the container edge (M3 carousel accessibility: "All items are the
 * same size", "reach the edges of the window", "the small carousel item is
 * only partially shown on screen", read 2026-12-11).
 */
const reducedHero = ({ config, gap, size, count, loop }: LayoutOptions): Layout => {
  const minSmall = config.minSmallItemWidth ?? CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH;
  const maxItem = count > 1 && size > gap + minSmall ? size - gap - minSmall : size;
  const itemSize = Math.max(1, Math.min(config.itemWidth ?? maxItem, maxItem));
  const pitch = itemSize + gap;
  const endless = !!loop && count * pitch >= size + itemSize;
  const end = Math.max(0, count * pitch - gap - size);
  const snaps = (): number[] => Array.from({ length: count }, (_, i) => i === count - 1 ? end : Math.min(i * pitch, end));
  return {
    itemSize,
    period: endless ? count * pitch : undefined,
    stops: endless ? endlessStops(count, pitch) : finiteStops(snaps(), end, pitch),
    range: (position) => endless
      ? between((position - itemSize) / pitch, (position + size) / pitch, count)
      : [Math.floor(position / pitch) - OVERSCAN, Math.floor((position + size) / pitch) + OVERSCAN],
    place: (position) => (occurrence, out) => {
      const start = occurrence * pitch - position;
      out.start = start;
      out.inset = 0;
      out.fade = 1;
      out.offscreen = start + itemSize <= 0.5 || start >= size - 0.5;
    },
  };
};

/** Null while there is nothing to lay out: no slide, no size. */
export const createLayout = (options: LayoutOptions): Layout | null => {
  if (options.size <= 0 || options.count === 0) return null;
  if (options.variant === CAROUSEL_VARIANTS.UNCONTAINED) {
    const widths = options.widths;
    if (widths && widths.length === options.count) return uncontainedWidths(options, widths);
    const layout = uncontained(options);
    if (!layout.stops.bounds) layout.period = options.count * (layout.itemSize + options.gap);
    return layout;
  }
  if (options.reduced && (options.variant === CAROUSEL_VARIANTS.HERO || options.variant === CAROUSEL_VARIANTS.HERO_CENTER)) {
    return reducedHero(options);
  }
  const keylines = keylinesFor(options);
  const legacy = contained(options, keylines);
  if (!options.reduced || options.variant !== CAROUSEL_VARIANTS.MULTI_BROWSE) return legacy;

  const fullItem = Math.min(options.config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH, options.size);
  const oversizedPreview = keylines.some(keyline => !keyline.isAnchor && keyline.size > fullItem);
  if (!oversizedPreview || !legacy?.stops.bounds?.[1] || landsAtTrailingInset(legacy, options)) return legacy;

  const capped = contained(options, keylinesFor(options, true));
  // Short strips may fit without scrolling. Keep their existing layout.
  return landsAtTrailingInset(capped, options) ? capped : legacy;
};
