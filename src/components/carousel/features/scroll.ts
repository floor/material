// src/components/carousel/features/scroll.ts
//
// Native scrolling for the carousel. The scroller is a real overflow
// container (touch, trackpad, wheel and assistive technologies work as
// they do anywhere), a track sized to the scroll range holds one snap
// point per item, and on every scroll event the items are placed from the
// keyline strategy: translated to their centre and clipped to their
// visible size, as the Compose carousel masks its items.

import { CarouselConfig, CarouselVariant } from "../types";
import { CAROUSEL_DEFAULTS, CAROUSEL_EVENTS, CAROUSEL_VARIANTS } from "../constants";
import { resolveLayoutDefaults } from "../config";
import { cornerToken } from "../../../core/theme/shape";
import { effectiveZoom } from "../../../core/dom/zoom";
import { getCleanup } from "../../../core/compose/cleanup";
import { isTextEditable } from "../../../core/dom/roving";
import {
  KeylineList,
  KeylineRules,
  multiBrowseKeylines,
  heroKeylines,
  cappedKeylines,
  fullScreenKeylines,
} from "../keylines";
import {
  Strategy,
  createStrategy,
  keylinesForScrollOffset,
  snapPositionOffset,
  maxScrollOffset,
  placeItemInto,
} from "../strategy";
import type { SlidesComponent } from "./slides";

/** A mouse drag faster than this (px per ms) advances one item in its direction */
const FLING_VELOCITY = 0.4;

/** Pointer travel below this is a click, not a drag */
const DRAG_THRESHOLD = 4;
/** 120 ms of quiet separates gestures while retaining a continuous momentum tail. */
const WHEEL_QUIET = 120;
/** Wait for the browser's own focus scroll (including its snap) to finish. */
const FOCUS_SCROLL_QUIET = 120;
/** A fresh wheel gesture still lands on a snap its destination has passed by less than this. */
const WHEEL_SNAP_REACH = 1;

/**
 * Whether a control that takes no text still uses the arrows, Home and End
 * itself: a select, a range or a radio button changes its value with them,
 * and a media player with controls seeks.
 */
const keepsArrows = (element: Element | null): boolean => {
  const name = element?.localName;
  if (name === "select") return true;
  if (name === "input") {
    const type = (element as HTMLInputElement).type;
    return type === "range" || type === "radio";
  }
  return (name === "video" || name === "audio") && (element as Element).hasAttribute("controls");
};

interface ScrollComponent {
  getCurrentSlide: () => number;
  getVariant: () => CarouselVariant;
  next: () => void;
  prev: () => void;
  goTo: (index: number) => void;
  setWheel: (on: boolean) => void;
  lifecycle: { destroy: () => void };
}

export const withScroll = (config: CarouselConfig) =>
  <C extends SlidesComponent & { emit?: (event: string, data?: unknown) => unknown; lifecycle?: { destroy: () => void } }>(
    component: C,
  ): C & ScrollComponent => {
    const { variant, gap, padding, snap } = resolveLayoutDefaults(config);
    const vertical = variant === CAROUSEL_VARIANTS.FULL_SCREEN;
    const rules: KeylineRules = {
      minSmallSize: config.minSmallItemWidth ?? CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH,
      maxSmallSize: config.maxSmallItemWidth ?? CAROUSEL_DEFAULTS.MAX_SMALL_ITEM_WIDTH,
      anchorSize: CAROUSEL_DEFAULTS.ANCHOR_SIZE,
      mediumLargeThreshold: CAROUSEL_DEFAULTS.MEDIUM_LARGE_THRESHOLD,
    };
    const cornerRadius = config.cornerRadius ?? CAROUSEL_DEFAULTS.CORNER_RADIUS;
    // The default corner reads the extra-large token, so a theme's corners
    // reach the items; a radius given in the config stays as given.
    const corner = cornerRadius === CAROUSEL_DEFAULTS.CORNER_RADIUS
      ? cornerToken("extra-large", cornerRadius, config.prefix)
      : `${cornerRadius}px`;
    const reduceMotion =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    const { element, scroller, track, layer, slideElements } = component;
    const prefix = component.getClass("carousel");
    const itemSelector = `.${prefix}__item`;
    const snapClass = `${prefix}__snap`;
    const activeElement = (): Element | null =>
      (scroller.getRootNode?.() as Document | ShadowRoot | undefined)?.activeElement ?? null;
    element.classList.toggle(`${prefix}--snap`, snap);

    // Direction: the scroll range is 0..scrollRange in logical terms, and the
    // browser's scrollLeft is that in LTR but 0..-scrollRange in RTL
    // (Chromium's negative RTL range), so every read and write of scrollLeft
    // passes through the normalized pair below. Placement mirrors too: the
    // snap points and items anchor to the track's right edge and the
    // translate negates. Vertical (full-screen) scrolls top to bottom in
    // either direction, so none of this applies there. The computed direction
    // inherits into a shadow tree, which is where an element's factory lives;
    // read it at build, and again in scrollPosition() and goTo(), where a
    // changed direction rebuilds. A flip at rest fires no scroll event (the
    // read would never run), so a dir observer below rebuilds it as well, and
    // build() clears the style cache whose key omits direction. The drag needs
    // none of this: it follows the pointer in physical space and the mirrored
    // gesture meets the mirrored range, so the one formula serves both
    // directions. The style read is optional-chained: server construction runs
    // this with a window that has no such method, and no direction to read
    // means left-to-right.
    const readRtl = (): boolean =>
      !vertical && window.getComputedStyle?.(scroller).direction === "rtl";
    let rtl = readRtl();
    // 1 in ltr, -1 in rtl: the physical scrollLeft of a logical offset is
    // offset * sign, and so is the velocity that advances by dragging. Set
    // by build(), which runs before anything reads it.
    let sign = rtl ? -1 : 1;

    let lastWheel = -Infinity;
    let strategy: Strategy | null = null;
    let count = 0;
    let containerSize = 0;
    let scrollOffsetAtStart = 0;
    let snapPositions: number[] = [];
    // One snap node per slide, kept from one build to the next: a build adds
    // or removes only the difference and moves the rest. `snapPlaced` is what
    // each node was last told, so a node whose place has not changed is not
    // written to.
    const snapPoints: HTMLElement[] = [];
    const snapPlaced: string[] = [];
    const dropSnapPoints = (keep: number): void => {
      while (snapPoints.length > keep) snapPoints.pop()!.remove();
      snapPlaced.length = snapPoints.length;
    };
    let currentIndex = Math.max(0, config.initialSlide ?? CAROUSEL_DEFAULTS.INITIAL_SLIDE);
    // What each slide was last told, as numbers: its start and its inset in
    // hundredths of a pixel, its fade in thousandths, and whether it is hidden
    // (NaN until told). A scroll event compares numbers and writes only the
    // style whose number changed: built as a string key for every slide on
    // every event, the same comparison was most of what a scroll allocated.
    // The slides are handed out (getElements), so a page can write on them:
    // what the layout owns on a slide is all written again when the slide
    // comes back into view. Outside writes on a visible slide last until then.
    let placed = new WeakMap<HTMLElement, Float64Array>();
    // Where layout() has each slide placed and the shift ranges interpolated:
    // one object and one list for the carousel's life, written on every event.
    const placement = { size: 0, center: 0 };
    // The two custom properties a slide is told, named once: built in layout(), each
    // name was a new string for every write.
    const insetProperty = `--${config.prefix}-carousel-inset`;
    const fadeProperty = `--${config.prefix}-carousel-fade`;
    const shiftKeylines: KeylineList = [];

    // A programmatic scroll reports its target, not every item it passes
    let pending: number | null = null;
    let pendingPosition = 0;
    let pendingTimer = 0;
    let keyboardFocusTarget: HTMLElement | null = null;
    let navigationEpoch = 0;
    let focusScrollTarget: HTMLElement | null = null;
    let focusScrollTimer = 0;
    const clearPending = (): void => {
      pending = null;
      window.clearTimeout(pendingTimer);
    };
    // Bound a stalled or detached scroll by idle time, not its total duration.
    const armPending = (position: number): void => {
      pendingPosition = position;
      window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(clearPending, 1000);
    };
    const expect = (index: number, position: number): void => {
      pending = index;
      armPending(position);
    };

    const readOffset = (): number => vertical ? scroller.scrollTop : scroller.scrollLeft * sign;
    const scrollPosition = (): number => {
      // A dir flip re-anchors the scroller, and a stale rtl here would clamp a
      // goTo() to no motion at all (no scroll event, nothing would self-heal),
      // so the read itself checks: a changed direction rebuilds the physical
      // anchors before the value returns (readRtl is false when vertical).
      if (readRtl() !== rtl) rebuild();
      return readOffset();
    };
    const setScrollPosition = (value: number, smooth: boolean): void => {
      const behavior = smooth && !reduceMotion?.matches ? "smooth" : "auto";
      const physical = value * sign;
      if (typeof scroller.scrollTo === "function")
        scroller.scrollTo(vertical ? { top: value, behavior } : { left: physical, behavior });
      else if (vertical) scroller.scrollTop = value;
      else scroller.scrollLeft = physical;
    };

    const emitChange = (): void => {
      component.emit?.(CAROUSEL_EVENTS.CHANGE, { value: currentIndex });
    };

    const nearestIndex = (position: number): number => {
      // An uncontained strip names the last of its tied end snaps. In a
      // multi-browse focal group, keep a selection that shares the nearest snap
      // so a scroll event cannot undo a keyboard or programmatic selection.
      const lastWins = variant === CAROUSEL_VARIANTS.UNCONTAINED;
      const keepGroupSelection = variant === CAROUSEL_VARIANTS.MULTI_BROWSE;
      let best = 0;
      let bestDistance = Number.MAX_VALUE;
      // An indexed loop: this runs on every scroll event, and a callback is a closure each time.
      for (let i = 0; i < snapPositions.length; i++) {
        const snapPosition = snapPositions[i]!;
        const distance = Math.abs(position - snapPosition);
        const selectedAtSameSnap = keepGroupSelection && i === currentIndex && snapPosition === snapPositions[best];
        if (distance < bestDistance || (distance === bestDistance && (lastWins || selectedAtSameSnap))) {
          bestDistance = distance;
          best = i;
        }
      }
      return best;
    };

    // ── Strategy ────────────────────────────────────────────────

    const buildKeylines = (size: number) => {
      const preferred = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
      if (variant === CAROUSEL_VARIANTS.FULL_SCREEN) return fullScreenKeylines(size, gap, rules);
      if (reduceMotion?.matches === true) {
        const itemSize = variant.startsWith("hero") ? Math.min(config.itemWidth ?? size, size) : preferred;
        return cappedKeylines(size, itemSize, gap, rules);
      }
      return variant.startsWith("hero")
        ? heroKeylines(size, config.itemWidth ?? null, gap, count, variant === CAROUSEL_VARIANTS.HERO_CENTER, rules)
        : multiBrowseKeylines(size, preferred, gap, count, rules);
    };

    const build = (): void => {
      rtl = readRtl();
      sign = rtl ? -1 : 1;
      // What a slide was told omits direction: a flip that keeps the logical
      // placement would otherwise skip the very transform whose sign changed.
      // (A WeakMap cannot be cleared, so build swaps in a fresh one.)
      placed = new WeakMap();
      count = slideElements.length;
      containerSize = vertical ? scroller.clientHeight : scroller.clientWidth;
      // The item layer is the viewport for the contained variants:
      // sticky-pinned at the inline start (or the top when vertical) and sized
      // to the container, so the scroll offset never reaches an item's
      // transform (see layout()). The uncontained strip moves natively with
      // the track and keeps that: its layer is a plain static box, so an item's
      // position is the scrolled coordinate space and a scroll shows before
      // any handler runs.
      if (variant === CAROUSEL_VARIANTS.UNCONTAINED) {
        layer.style.position = "static";
        layer.style.width = "";
        layer.style.height = "";
        layer.style.top = "";
        layer.style.left = "";
        layer.style.right = "";
      } else if (vertical) {
        layer.style.position = "";
        layer.style.width = "100%";
        layer.style.height = `${containerSize}px`;
        layer.style.top = "0";
        layer.style.left = "0";
        layer.style.right = "";
      } else {
        layer.style.position = "";
        layer.style.width = `${containerSize}px`;
        layer.style.height = "100%";
        layer.style.top = "0";
        layer.style.left = rtl ? "auto" : "0";
        layer.style.right = rtl ? "0" : "auto";
      }
      currentIndex = count ? Math.min(currentIndex, count - 1) : 0;
      if (containerSize <= 0 || count === 0) {
        strategy = null;
        if (count === 0) {
          // Nothing left to snap to: the last slide's node and the track's
          // length would otherwise stay behind.
          dropSnapPoints(0);
          snapPositions = [];
          track.style.width = "";
          track.style.height = "";
        }
        return;
      }
      const isUncontained = variant === CAROUSEL_VARIANTS.UNCONTAINED;
      strategy = isUncontained
        ? ({ itemSize: config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH, gap, valid: true } as Strategy)
        : createStrategy(buildKeylines(containerSize), containerSize, gap, padding, padding);
      if (!strategy.valid) {
        strategy = null;
        return;
      }

      const unit = strategy.itemSize + strategy.gap;
      scrollOffsetAtStart = isUncontained ? 0 : -snapPositionOffset(strategy, 0, count);
      // Uncontained: the scroll ends where the content ends — the last item
      // flush with the end edge plus the trailing padding — instead of at
      // the last item's snap position, which would pull that item to the
      // start edge and leave an empty space after it wider than an item.
      // The snap positions beyond the end cap to the range, so goTo(last),
      // the wheel, the drag and the readout all settle on the same edge.
      const contentLength = padding + count * unit + padding - strategy.gap;
      const maxScroll = isUncontained ? Math.max(0, contentLength - containerSize) : Number.MAX_SAFE_INTEGER;
      // goTo and the settle check clamp to the range; the track covers the
      // whole content — the last item extends past its own snap, and a
      // track cut at the snap would clip it when the viewport is narrower
      // than an item.
      // The last item's snap IS the content end: in a viewport narrower
      // than an item, showing that item unclipped means scrolling past its
      // natural snap to the end of the content, and the goTo(last), End and
      // wheel paths must all land on the same edge.
      snapPositions = slideElements.map((_, i) =>
        isUncontained
          ? i === count - 1
            ? maxScroll
            : Math.min(i * unit, maxScroll)
          : i * unit - snapPositionOffset(strategy!, i, count) - scrollOffsetAtStart,
      );
      const scrollRange = isUncontained ? maxScroll : Math.max(0, snapPositions[count - 1] ?? 0);
      if (variant === CAROUSEL_VARIANTS.MULTI_BROWSE) {
        // The strategy can assign a late item to the first focal slot even
        // when that snap would overshoot the final focal group. Share the
        // reachable stop with the following items to keep selection in order.
        let previous = 0;
        snapPositions = snapPositions.map(position => {
          previous = Math.min(scrollRange, Math.max(previous, position));
          return previous;
        });
      }

      // Track length and one snap point per item
      track.style[vertical ? "height" : "width"] = `${containerSize + scrollRange}px`;
      track.style[vertical ? "width" : "height"] = "";
      dropSnapPoints(count);
      const fragment = document.createDocumentFragment();
      snapPositions.forEach((snapPosition, i) => {
        // Snap points sit at their logical offset from the inline-start edge:
        // the track's left in LTR, its right in RTL, where scroll-snap-align:
        // start aligns the point's right edge and scrollLeft settles at the
        // negated offset. The stylesheet's left: 0 must not win over right.
        const side = vertical ? "top" : rtl ? "right" : "left";
        const placed = `${side}:${snapPosition}:${rtl}`;
        let point = snapPoints[i];
        if (!point) {
          point = document.createElement("div");
          point.className = snapClass;
          snapPoints.push(point);
          fragment.appendChild(point);
        } else if (snapPlaced[i] === placed) {
          return;
        } else {
          // The side it was placed on may have changed with the direction.
          point.style.top = point.style.left = point.style.right = "";
        }
        point.style[side] = `${snapPosition}px`;
        if (rtl) point.style.left = "auto";
        snapPlaced[i] = placed;
      });
      if (fragment.firstChild) track.appendChild(fragment);

      slideElements.forEach((el) => {
        el.style[vertical ? "height" : "width"] = `${strategy!.itemSize}px`;
        el.style[vertical ? "width" : "height"] = "";
        // Items anchor to the track's inline-start edge, so the negated
        // translate in layout() places them mirrored (the stylesheet's left: 0
        // would otherwise win over right: 0).
        el.style.left = rtl ? "auto" : "";
        el.style.right = rtl ? "0" : "";
      });
      element.style.setProperty(`--${config.prefix}-carousel-corner`, corner);
    };

    // ── Placement ───────────────────────────────────────────────

    const layout = (report = true): void => {
      if (!strategy) return;
      // Read once, before anything is written: this is the scroll listener,
      // and the position read checks the computed direction. Asked again
      // after the writes below, it forced a style recalculation on every
      // scroll event.
      const position = scrollPosition();
      const isUncontained = variant === CAROUSEL_VARIANTS.UNCONTAINED;
      const itemSize = strategy.itemSize;
      const unit = itemSize + strategy.gap;
      const scrollOffset = position + scrollOffsetAtStart;
      const keylines = isUncontained ? null : keylinesForScrollOffset(strategy, scrollOffset, maxScrollOffset(strategy, count), false, shiftKeylines);
      const fadeRange = strategy.maxItemSize - strategy.minItemSize;
      const focused = activeElement()?.closest(itemSelector);

      for (let i = 0; i < count; i++) {
        const el = slideElements[i]!;
        // Uncontained items flow with the scroll in the track's own
        // coordinate space (their layer is static). Contained items are
        // placed in container coordinates only: their layer is the viewport.
        let start = padding + i * unit;
        let inset = 0;
        let fade = 1;
        let offscreen = false;
        if (!isUncontained) {
          placeItemInto(strategy, keylines!, i, scrollOffset, placement);
          const visible = Math.max(0, Math.min(itemSize, placement.size));
          start = placement.center - itemSize / 2;
          offscreen = placement.center + visible / 2 < -itemSize || placement.center - visible / 2 > containerSize + itemSize;
          inset = Math.max(0, (itemSize - visible) / 2);
          if (fadeRange > 0) fade = Math.min(1, Math.max(0, (visible - strategy.minItemSize) / fadeRange));
        }
        let told = placed.get(el);
        if (!told) placed.set(el, (told = new Float64Array(4).fill(NaN)));
        // A kept slide still needs its offscreen transform and clip. Simply
        // revealing it would paint it at its stale position (or at the origin).
        if (offscreen && el !== focused && el !== keyboardFocusTarget) {
          if (told[3] !== 1) {
            told[3] = 1;
            el.style.visibility = "hidden";
          }
          continue;
        }
        if (told[3] !== 0) {
          // Back in view, or told for the first time: everything is written,
          // whatever it was told before it left.
          told.fill(NaN);
          told[3] = 0;
          el.style.visibility = "";
        }
        const startKey = Math.round(start * 100);
        if (told[0] !== startKey) {
          told[0] = startKey;
          el.style.transform = vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
        }
        const insetKey = Math.round(inset * 100);
        if (told[1] !== insetKey) {
          told[1] = insetKey;
          el.style.clipPath = inset > 0 ? (vertical ? `inset(${inset}px 0 round ${corner})` : `inset(0 ${inset}px round ${corner})`) : "";
          el.style.setProperty(insetProperty, vertical ? `${inset}px 0` : `0 ${inset}px`);
        }
        const fadeKey = Math.round(fade * 1000);
        if (told[2] !== fadeKey) {
          told[2] = fadeKey;
          el.style.setProperty(fadeProperty, fade.toFixed(3));
        }
      }

      if (!report) return;
      if (pending !== null) {
        if (Math.abs(position - (snapPositions[pending] ?? 0)) < 1) clearPending();
        else if (Math.abs(position - pendingPosition) >= 0.5) armPending(position);
        return;
      }
      const index = nearestIndex(position);
      if (index !== currentIndex) {
        currentIndex = index;
        emitChange();
      }
    };
    const handleScroll = (): void => {
      layout();
      if (focusScrollTarget) waitForFocusScroll();
    };

    const rebuild = (): void => {
      stopWheel();
      build();
      if (strategy) {
        expect(currentIndex, readOffset());
        setScrollPosition(snapPositions[currentIndex] ?? 0, false);
      } else clearPending();
      layout();
    };

    // ── Navigation ──────────────────────────────────────────────

    const goTo = (index: number): void => {
      cancelFocusScroll();
      navigationEpoch++;
      stopWheel();
      if (!count) return;
      // goTo writes without reading, so the flip check scrollPosition() owns
      // would not run (a stale rtl would clamp this very write to no motion):
      // bring the direction current by asking for the position.
      const position = scrollPosition();
      const target = Math.min(Math.max(index, 0), count - 1);
      if (strategy) {
        const destination = snapPositions[target] ?? 0;
        expect(target, position);
        setScrollPosition(destination, true);
        // Zero-distance and reduced-motion requests can settle without a
        // scroll event. Place the reduced-motion destination in the same task.
        if (Math.abs(readOffset() - destination) < 1) clearPending();
        if (reduceMotion?.matches) layout(false);
      }
      if (target !== currentIndex) {
        currentIndex = target;
        emitChange();
      }
    };
    const next = (): void => goTo(currentIndex + 1);
    const prev = (): void => goTo(currentIndex - 1);

    // ── Keyboard and focus (m3.material.io carousel accessibility) ──

    const indexOf = (target: EventTarget | null): number => {
      const item = (target as HTMLElement | null)?.closest?.(itemSelector) as HTMLElement | null;
      return item ? slideElements.indexOf(item) : -1;
    };

    const cancelFocusScroll = (): void => {
      if (!focusScrollTarget) return;
      focusScrollTarget = null;
      window.clearTimeout(focusScrollTimer);
    };
    const waitForFocusScroll = (): void => {
      window.clearTimeout(focusScrollTimer);
      focusScrollTimer = window.setTimeout(() => {
        const slide = focusScrollTarget;
        focusScrollTarget = null;
        if (!slide || !scroller.isConnected || !slide.contains(activeElement())) return;
        const index = slideElements.indexOf(slide);
        const position = scrollPosition();
        if (index >= 0 && Math.abs(position - (snapPositions[index] ?? position)) >= 1) goTo(index);
      }, FOCUS_SCROLL_QUIET);
    };

    const handleKeyDown = (e: KeyboardEvent): void => {
      ignorePointerFocus = false;
      stopWheel();
      // A slide holds any content. In a text field the arrows, Home and End
      // move the caret; in a select, a range or a radio group they change the
      // value; in a media player they seek: they are that control's keys, not
      // the carousel's. So is a key a control in the slide has already used
      // and cancelled (a custom slider, a tab list). The control is the first
      // entry of the composed path, since inside another element's open
      // shadow tree the event's target is that element. A closed shadow tree
      // hides its control: the carousel then sees the host alone.
      const origin = (e.composedPath?.()[0] ?? e.target) as Element | null;
      if (e.defaultPrevented || isTextEditable(origin) || keepsArrows(origin)) return;
      const from = indexOf(e.target);
      if (from < 0) return;
      scrollPosition();
      // Arrows are physical: the forward item sits leftwards on an RTL page.
      const forward = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
      const backward = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
      let target = -1;
      if (e.key === forward) target = from + 1;
      else if (e.key === backward) target = from - 1;
      else if (e.key === "Home") target = 0;
      else if (e.key === "End") target = count - 1;
      if (target < 0 || target >= count) return;
      e.preventDefault();
      const slide = slideElements[target]!;
      const previousFocus = activeElement();
      const previousTarget = keyboardFocusTarget;
      const epoch = navigationEpoch;
      let receivedFocus = false;
      const markFocus = (): void => { receivedFocus = true; };
      slide.addEventListener("focus", markFocus, { capture: true, once: true });
      keyboardFocusTarget = slide;
      try {
        if (slide.style.visibility === "hidden") layout(false);
        slide.focus({ preventScroll: true });
      } finally {
        keyboardFocusTarget = previousTarget;
        slide.removeEventListener("focus", markFocus, true);
      }
      // An app may redirect this focus or call goTo synchronously. A failed
      // focus on an app-inert slide still performs the existing selection.
      const focused = activeElement();
      const index = slideElements.indexOf(slide);
      if (index >= 0 && navigationEpoch === epoch &&
          (slide.contains(focused) || (!receivedFocus && focused === previousFocus))) goTo(index);
      layout(false);
    };

    const handleFocusIn = (e: FocusEvent): void => {
      // A pointer press focuses the slide under it, and goTo there would
      // scroll the carousel away from a pointer that is holding it — the
      // press may be a drag. The click after the release selects the slide
      // instead; the keyboard keeps its follow-focus.
      if (dragging || e.target === keyboardFocusTarget) return;
      if (ignorePointerFocus) {
        ignorePointerFocus = false;
        return;
      }
      const index = indexOf(e.target);
      if (index < 0) return;
      const slide = slideElements[index]!;
      if (index !== currentIndex) {
        const epoch = navigationEpoch + 1;
        goTo(index);
        if (navigationEpoch !== epoch || !slide.contains(activeElement())) return;
        // Native Tab can replace the smooth scroll started in focus-in.
        // Keep its focused node, then correct the position at most once.
        focusScrollTarget = slide;
      }
      if (focusScrollTarget === slide) waitForFocusScroll();
    };
    const handleFocusOut = (e: FocusEvent): void => {
      if (indexOf(e.target) !== indexOf(e.relatedTarget)) {
        cancelFocusScroll();
        layout(false);
      }
    };

    // ── Mouse drag (touch and trackpad scroll natively) ─────────

    let dragging = false;
    // A pointer gesture moves focus to the slide under it (the press's
    // default action), and that focus is not the keyboard's follow-focus:
    // taken as one, it scrolls the strip back to the slide the gesture
    // started on after every drag — the release's own focus, or the clicked
    // slide's, glides the strip home with snapping off (owner, 2026-11-25).
    // The next press or key clears the guard, so a click still selects by its
    // click and Tab, the arrows and Home/End keep their follow-focus.
    let ignorePointerFocus = false;
    // The pointer that started the drag: a release of any other pointer (a
    // second mouse, a touch elsewhere) is not this drag's release.
    let dragPointer: number | null = null;
    let dragged = false;
    let dragStart = 0;
    let dragScrollStart = 0;
    let dragZoom = 1;
    let dragLast = 0;
    let dragLastTime = 0;
    let dragVelocity = 0;
    let settleTimer = 0;

    // While the mouse drags and until the release scroll settles, the
    // snap points are off so they do not fight the pointer
    const restoreSnap = (): void => {
      window.clearTimeout(settleTimer);
      scroller.removeEventListener("scrollend", restoreSnap);
      delete element.dataset.settling;
    };

    const handlePointerDown = (e: PointerEvent): void => {
      cancelFocusScroll();
      stopWheel();
      clearPending();
      ignorePointerFocus = false;
      if (e.pointerType !== "mouse" || e.button !== 0 || !strategy) return;
      dragging = true;
      dragPointer = e.pointerId;
      lastWheel = -Infinity;
      dragged = false;
      dragStart = vertical ? e.clientY : e.clientX;
      dragLast = dragStart;
      dragLastTime = e.timeStamp;
      dragVelocity = 0;
      // The physical position on the dragged axis, matching the physical
      // write below: a logical read would be positive in RTL, where the
      // write must go more negative, and every drag would jump to 0.
      dragScrollStart = scroller[vertical ? "scrollTop" : "scrollLeft"];
      // Read where the drag starts, not on each move: where the engine has no
      // currentCSSZoom this reads the computed style of every ancestor.
      dragZoom = effectiveZoom(scroller);
      restoreSnap();
      element.dataset.settling = "true";
    };

    /**
     * One idempotent end for every way a drag stops without its release: a
     * cancelled pointer, the capture lost (a context menu over a slide
     * releases it without any cancel event), the buttons read 0 on a move,
     * or the window blurring. Snap and data-dragging restore every time, and
     * a drag ended this way sends no click, so `dragged` must not outlive it
     * — the next real click on a slide must work.
     */
    const endDrag = (e?: Event): void => {
      if (!dragging) return;
      // Only the pointer that started the drag ends it.
      if (e && dragPointer !== null && "pointerId" in e && (e as PointerEvent).pointerId !== dragPointer) return;
      dragging = false;
      dragPointer = null;
      if (dragged) ignorePointerFocus = true;
      dragged = false;
      delete element.dataset.dragging;
      restoreSnap();
    };

    const handlePointerMove = (e: PointerEvent): void => {
      if (!dragging) return;
      if (dragPointer !== null && e.pointerId !== dragPointer) return;
      // The release may go unseen — outside the window, into a menu that
      // took the mouse. The first move with no button down ends the drag
      // instead of following a mouse the user no longer holds.
      if (e.buttons === 0) {
        if (scroller.hasPointerCapture(e.pointerId)) scroller.releasePointerCapture(e.pointerId);
        endDrag(e);
        return;
      }
      const position = vertical ? e.clientY : e.clientX;
      const delta = position - dragStart;
      if (!dragged && Math.abs(delta) < DRAG_THRESHOLD) return;
      if (!dragged) {
        // The capture starts here, not at the press: a press that never
        // becomes a drag must leave the pointer with the slide, or the
        // rerouted click would keep every link and button inside a slide
        // from working.
        dragged = true;
        scroller.setPointerCapture(e.pointerId);
      }
      element.dataset.dragging = "true";
      const dt = e.timeStamp - dragLastTime;
      // dragVelocity is logical (* sign at its source): the velocity that
      // advances is negative in either direction.
      if (dt > 0) dragVelocity = ((position - dragLast) / dt) * sign;
      dragLast = position;
      dragLastTime = e.timeStamp;
      // No rtl term: the drag follows the pointer physically, and the
      // mirrored gesture (right-drag advances) meets the mirrored range.
      // A pointer delta is in zoomed viewport pixels and the scroll position
      // in the element's own: under CSS `zoom` the strip otherwise moves the
      // delta times the zoom (120 px dragged moved 92 at 0.7 and 66 at 0.5,
      // md3.io measured 2026-11-25).
      scroller[vertical ? "scrollTop" : "scrollLeft"] = dragScrollStart - delta / dragZoom;
      e.preventDefault();
    };

    const handlePointerUp = (e: PointerEvent): void => {
      if (!dragging) return;
      // A release of another pointer is not this drag's release.
      if (dragPointer !== null && e.pointerId !== dragPointer) return;
      dragging = false;
      dragPointer = null;
      if (scroller.hasPointerCapture(e.pointerId)) scroller.releasePointerCapture(e.pointerId);
      delete element.dataset.dragging;
      if (!dragged) {
        restoreSnap();
        return;
      }
      // The release focuses the slide it happened on: not a selection.
      ignorePointerFocus = true;
      if (snap) {
        let target = nearestIndex(scrollPosition());
        // dragVelocity is logical (* sign at its source): the velocity that
        // advances is negative in either direction.
        if (dragVelocity < -FLING_VELOCITY) target = Math.min(count - 1, target + 1);
        else if (dragVelocity > FLING_VELOCITY) target = Math.max(0, target - 1);
        goTo(target);
        scroller.addEventListener("scrollend", restoreSnap, { once: true });
        settleTimer = window.setTimeout(restoreSnap, 600);
      } else {
        restoreSnap();
      }
    };

    // A drag must not activate a link or button inside the item
    const handleClick = (e: MouseEvent): void => {
      if (dragged) {
        dragged = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // A click on a slide selects it. The slide resolves from the composed
      // path: the element's shadow boundary sits between this listener and
      // the item, where closest() and focus do not reach. Selection happens
      // on the click, after the release, so a press never scrolls. No
      // preventDefault here, so a link inside the slide still opens.
      const slide = (e.composedPath() as EventTarget[]).find((node) => slideElements.includes(node as HTMLElement)) as HTMLElement | undefined;
      if (slide) {
        const index = slideElements.indexOf(slide);
        if (index !== currentIndex) goTo(index);
      }
    };

    // The slides carry real images and links, which the browser would drag
    // natively — its ghost takes the gesture and its own drag out of the
    // carousel's hands. Inside the carousel, the drag is the carousel's;
    // links still open by click.
    const handleDragStart = (e: DragEvent): void => {
      e.preventDefault();
    };

    // ── Opt-in mouse wheel ──────────────────────────────────────

    let wheelDirection = 0;
    let wheelStart = 0;
    let wheelDelta = 0;
    let wheelTarget = 0;
    let wheelFrame = 0;
    let wheelPosition = 0;
    let wheelVelocity = 0;
    let wheelTime = 0;
    let wheelSnap: string | null = null;
    let wheelSnapPriority = "";
    const stopWheel = (resetGesture = true): void => {
      if (wheelFrame) window.cancelAnimationFrame(wheelFrame);
      wheelFrame = 0;
      wheelVelocity = 0;
      if (resetGesture) lastWheel = -Infinity;
      if (wheelSnap !== null) {
        scroller.style.setProperty("scroll-snap-type", wheelSnap, wheelSnapPriority);
        wheelSnap = null;
        clearPending();
      }
    };
    const glide = (now: number): void => {
      // Exact critically damped spring, in seconds. Retargets change only the
      // destination: position and velocity survive. 12/s settles a notch in
      // about 0.8s, with no overshoot and no frame-rate-dependent integration.
      const dt = (now - wheelTime) / 1000;
      wheelTime = now;
      const offset = wheelPosition - wheelTarget;
      const decay = Math.exp(-12 * dt);
      const carry = wheelVelocity + 12 * offset;
      wheelPosition = wheelTarget + (offset + carry * dt) * decay;
      wheelVelocity = (wheelVelocity - 12 * carry * dt) * decay;
      // A fresh gesture after quiet can choose a nearer target while the old
      // velocity is still high. Land there rather than overshooting it.
      const resting = wheelDirection * (wheelPosition - wheelTarget) >= 0 ||
        (Math.abs(wheelPosition - wheelTarget) < 0.5 && Math.abs(wheelVelocity) < 5);
      scroller.scrollLeft = (resting ? wheelTarget : wheelPosition) * sign;
      if (resting) stopWheel(false);
      else wheelFrame = window.requestAnimationFrame(glide);
    };
    const handleTouchStart = (): void => {
      cancelFocusScroll();
      stopWheel();
      clearPending();
    };
    const handleNativeWheel = (e: WheelEvent): void => {
      if (e.ctrlKey) return;
      cancelFocusScroll();
      clearPending();
    };
    const handleWheel = (e: WheelEvent): void => {
      if (e.ctrlKey || dragging || !strategy) return;
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) {
        handleNativeWheel(e);
        return;
      }
      const position = scrollPosition();
      const end = snapPositions[count - 1] ?? 0;
      const direction = Math.sign(e.deltaY);
      // Use the physical range: a smooth navigation may still be travelling.
      if (direction < 0 ? position <= 1 : position >= end - 1) return;
      e.preventDefault();
      cancelFocusScroll();
      if (direction !== wheelDirection) stopWheel();
      const fresh = e.timeStamp - lastWheel >= WHEEL_QUIET || direction !== wheelDirection;
      if (fresh) {
        wheelStart = position;
        wheelDelta = 0;
        wheelTarget = position;
      }
      lastWheel = e.timeStamp;
      wheelDirection = direction;
      // Lines use computed line height (16px for "normal"); pages use the viewport.
      const unit = e.deltaMode === 1
        ? parseFloat(window.getComputedStyle(scroller).lineHeight) || 16
        : e.deltaMode === 2 ? containerSize : 1;
      wheelDelta += e.deltaY * unit;
      const destination = Math.max(0, Math.min(end, wheelStart + wheelDelta));
      let index = direction > 0 ? count - 1 : 0;
      // A fresh gesture still lands on a snap its destination has passed by
      // less than WHEEL_SNAP_REACH: a notch that starts just short of a snap
      // lands on it, not the next one. A continuing gesture keeps the exact
      // threshold, so its accumulation moves on as soon as it passes a snap.
      const reach = fresh ? WHEEL_SNAP_REACH : 0;
      for (let i = direction > 0 ? 0 : count - 1; i >= 0 && i < count; i += direction) {
        if (direction * (snapPositions[i]! - destination) >= -reach &&
            direction * (snapPositions[i]! - wheelStart) > 0) {
          index = i;
          break;
        }
      }
      // The capped end ties several snaps to the range: the wheel names the
      // item actually in view — the last of the tied snaps (the backward
      // scan already starts there), so a wheel to the end reads 24 / 24.
      // A multi-browse group keeps its first member on a forward wheel
      // gesture. Its other members can be selected directly at that stop.
      if (variant === CAROUSEL_VARIANTS.UNCONTAINED && direction > 0) {
        while (index + 1 < count && snapPositions[index + 1] === snapPositions[index]) index++;
      }
      const target = snapPositions[index]!;
      // One spring for notches and momentum avoids switching animation engines
      // when a second wheel event arrives. Suspend native snap until landing.
      if (direction * (target - wheelTarget) > 0) {
        wheelTarget = target;
        expect(index, position);
        if (reduceMotion?.matches) {
          setScrollPosition(target, false);
        } else if (!wheelFrame) {
          wheelSnap = scroller.style.getPropertyValue("scroll-snap-type");
          wheelSnapPriority = scroller.style.getPropertyPriority("scroll-snap-type");
          scroller.style.setProperty("scroll-snap-type", "none");
          // Also cancel any native smooth navigation already in flight.
          scroller.scrollLeft = position * sign;
          wheelPosition = position;
          wheelTime = performance.now();
          wheelFrame = window.requestAnimationFrame(glide);
        }
        if (index !== currentIndex) {
          currentIndex = index;
          emitChange();
        }
      } else expect(currentIndex, position);
    };
    const setWheel = (on: boolean): void => {
      scroller.removeEventListener("wheel", handleWheel);
      scroller.removeEventListener("wheel", handleNativeWheel);
      stopWheel();
      if (on && !vertical) scroller.addEventListener("wheel", handleWheel, { passive: false });
      else scroller.addEventListener("wheel", handleNativeWheel, { passive: true });
    };

    // ── Wiring ──────────────────────────────────────────────────

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    setWheel(!!config.wheel);
    scroller.addEventListener("touchstart", handleTouchStart, { passive: true });
    scroller.addEventListener("keydown", handleKeyDown);
    scroller.addEventListener("focusin", handleFocusIn);
    scroller.addEventListener("focusout", handleFocusOut);
    scroller.addEventListener("pointerdown", handlePointerDown);
    scroller.addEventListener("pointermove", handlePointerMove);
    scroller.addEventListener("pointerup", handlePointerUp);
    // A press released outside the scroller before the capture starts reaches
    // the scroller no event: the pointerup lands on whatever is under it. The
    // window sees it in the capture phase, so snapping comes back even for a
    // press that never became a drag — and an element under the pointer that
    // stops propagation cannot hold the release back. A drag with capture
    // sends both, the handler is idempotent, and only the pointer that started
    // the drag counts.
    window.addEventListener("pointerup", handlePointerUp, { capture: true });
    window.addEventListener("pointercancel", endDrag, { capture: true });
    scroller.addEventListener("pointercancel", endDrag);
    scroller.addEventListener("lostpointercapture", endDrag);
    scroller.addEventListener("dragstart", handleDragStart);
    scroller.addEventListener("click", handleClick, true);
    window.addEventListener("blur", endDrag);
    // A Tab into the carousel from outside sends its keydown elsewhere: the
    // guard must not swallow that focus, so the window sees every key.
    const clearPointerFocus = (): void => {
      ignorePointerFocus = false;
    };
    window.addEventListener("keydown", clearPointerFocus, { capture: true });
    reduceMotion?.addEventListener?.("change", rebuild);

    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(rebuild) : null;
    resizeObserver?.observe(scroller);
    // A flip at rest moves nothing (logical 0 is physical 0 either way), so
    // no scroll event fires and the flip check in scrollPosition() never
    // runs: watch the dir attribute itself, anywhere in the document.
    const directionObserver = typeof MutationObserver === "function" ? new MutationObserver(rebuild) : null;
    directionObserver?.observe(document.documentElement, { attributeFilter: ["dir"], subtree: true });

    component.onSlidesChanged(rebuild);
    rebuild();

    const enhanced = component as C & ScrollComponent;
    enhanced.getCurrentSlide = () => currentIndex;
    enhanced.getVariant = () => variant;
    enhanced.next = next;
    enhanced.prev = prev;
    enhanced.goTo = goTo;
    enhanced.setWheel = setWheel;
    // On the cleanup scope, so the lifecycle object stays the one
    // withLifecycle built: replacing it with `{ destroy }` took mount, unmount
    // and isMounted off the composed component.
    const resources = getCleanup(component);
    resources.add(() => {
      setWheel(false);
      restoreSnap();
      resizeObserver?.disconnect();
      directionObserver?.disconnect();
      reduceMotion?.removeEventListener?.("change", rebuild);
      cancelFocusScroll();
      clearPending();
      scroller.removeEventListener("scroll", handleScroll);
      scroller.removeEventListener("wheel", handleNativeWheel);
      scroller.removeEventListener("touchstart", handleTouchStart);
      scroller.removeEventListener("keydown", handleKeyDown);
      scroller.removeEventListener("focusin", handleFocusIn);
      scroller.removeEventListener("focusout", handleFocusOut);
      scroller.removeEventListener("pointerdown", handlePointerDown);
      scroller.removeEventListener("pointermove", handlePointerMove);
      scroller.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointerup", handlePointerUp, { capture: true });
      window.removeEventListener("pointercancel", endDrag, { capture: true });
      scroller.removeEventListener("pointercancel", endDrag);
      scroller.removeEventListener("lostpointercapture", endDrag);
      scroller.removeEventListener("dragstart", handleDragStart);
      scroller.removeEventListener("click", handleClick, true);
      window.removeEventListener("blur", endDrag);
      window.removeEventListener("keydown", clearPointerFocus, { capture: true });
    });
    enhanced.lifecycle ??= { destroy: () => resources.destroy() };
    return enhanced;
  };
