// src/components/carousel/engine/windowed.ts
//
// The carousel's engine. Nothing scrolls natively: one position is moved by the
// hand, the wheel, the keys and the API, and the slides near it are placed from
// the carousel's own keylines.

import type { CarouselConfig, CarouselEngine } from "../types";
import type { CarouselPreviewLayout } from "./preview";
import { CAROUSEL_DEFAULTS, CAROUSEL_EVENTS, CAROUSEL_VARIANTS } from "../constants";
import { resolveLayoutDefaults } from "../config";
import { cornerToken } from "../../../core/theme/shape";
import { getCleanup } from "../../../core/compose/cleanup";
import { withLifecycle } from "../../../core/compose/features/lifecycle";
import { isTextEditable } from "../../../core/dom/roving";
import { createAnnouncer } from "./announce";
import { attachScrollInput, createScrollEngine } from "../../../core/scroll/engine";
import { REST_DISTANCE } from "../../../core/scroll/release";
import { carouselPreset, trackFor } from "./scroll";
import { tabNeighbor } from "./focus";
import { keepsArrows } from "./input";
import { type Layout, createLayout } from "./geometry";
import { type SlideRecord, createSlides } from "./slides";

export type InitialCarouselRender =
  | { size: number; elements?: never; style?: never }
  | { elements: readonly HTMLElement[]; style?: HTMLStyleElement; size?: never };

const SERVER_WINDOW = 18;

type LayoutObserverEntry = {
  read: () => { nextSize: number; nextRtl: boolean } | null;
  apply: (nextSize: number, nextRtl: boolean) => void;
};

const resizePools = new WeakMap<typeof ResizeObserver, {
  observer: ResizeObserver;
  targets: Map<Element, LayoutObserverEntry>;
}>();

const observeResize = (scroller: HTMLElement, entry: LayoutObserverEntry): (() => void) | null => {
  if (typeof ResizeObserver !== "function") return null;
  const Ctor = ResizeObserver;
  let pool = resizePools.get(Ctor);
  if (!pool) {
    const targets = new Map<Element, LayoutObserverEntry>();
    const observer = new Ctor((entries) => {
      // Read all resized carousels before any DOM write so multiple instances
      // mounted in the same frame do not interleave reads and writes (#1103).
      const list = Array.isArray(entries) && entries.length > 0
        ? entries.map((observed) => targets.get(observed.target)).filter((t): t is LayoutObserverEntry => t !== undefined)
        : [...targets.values()];
      const pending: Array<{ entry: LayoutObserverEntry; nextSize: number; nextRtl: boolean }> = [];
      for (const target of list) {
        const delta = target.read();
        if (delta) pending.push({ entry: target, ...delta });
      }
      for (const item of pending) {
        item.entry.apply(item.nextSize, item.nextRtl);
      }
    });
    pool = { observer, targets };
    resizePools.set(Ctor, pool);
  }
  pool.targets.set(scroller, entry);
  pool.observer.observe(scroller);
  const activePool = pool;
  return () => {
    activePool.targets.delete(scroller);
    activePool.observer.unobserve?.(scroller);
    if (activePool.targets.size === 0) {
      activePool.observer.disconnect();
      if (resizePools.get(Ctor) === activePool) resizePools.delete(Ctor);
    }
  };
};

const directionPools = new WeakMap<Document, {
  observer: MutationObserver;
  targets: Set<LayoutObserverEntry>;
}>();

const observeDirection = (doc: Document, entry: LayoutObserverEntry): (() => void) | null => {
  if (typeof MutationObserver !== "function" || !doc.documentElement) return null;
  let pool = directionPools.get(doc);
  if (!pool) {
    const targets = new Set<LayoutObserverEntry>();
    const observer = new MutationObserver(() => {
      const pending: Array<{ entry: LayoutObserverEntry; nextSize: number; nextRtl: boolean }> = [];
      for (const target of targets) {
        const delta = target.read();
        if (delta) pending.push({ entry: target, ...delta });
      }
      for (const item of pending) {
        item.entry.apply(item.nextSize, item.nextRtl);
      }
    });
    observer.observe(doc.documentElement, { attributeFilter: ["dir"], subtree: true });
    pool = { observer, targets };
    directionPools.set(doc, pool);
  }
  pool.targets.add(entry);
  const activePool = pool;
  return () => {
    activePool.targets.delete(entry);
    if (activePool.targets.size === 0) {
      activePool.observer.disconnect();
      if (directionPools.get(doc) === activePool) directionPools.delete(doc);
    }
  };
};

/** Moves a carousel's slides itself, with only those near the position in the page. */
export const windowed = (config: CarouselConfig, initial?: InitialCarouselRender): ReturnType<CarouselEngine> => (host) => {
  const { size: previewSize } = initial ?? {};
  const { variant, gap, padding, snap } = resolveLayoutDefaults(config);
  const vertical = variant === CAROUSEL_VARIANTS.FULL_SCREEN;
  // Hero and full-screen show one slide at a time: a throw goes one stop.
  const single = variant !== CAROUSEL_VARIANTS.MULTI_BROWSE && variant !== CAROUSEL_VARIANTS.UNCONTAINED;
  // Full-screen keeps the 28dp extra-large corner by default (owner decision
  // 2026-12-13, #1620; restoring v3.18.0). An authored cornerRadius, 0 included, wins.
  const cornerRadius = config.cornerRadius ?? CAROUSEL_DEFAULTS.CORNER_RADIUS;
  const corner = cornerRadius === CAROUSEL_DEFAULTS.CORNER_RADIUS
    ? cornerToken("extra-large", cornerRadius, config.prefix)
    : `${cornerRadius}px`;
  const reduceMotion = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const reduced = (): boolean => reduceMotion?.matches === true;

  const { element } = host;
  const prefix = host.getClass("carousel");
  // Both sides of a contained strip. The layout then sees the content box.
  const padsInline = !vertical && variant !== CAROUSEL_VARIANTS.UNCONTAINED;
  // Reduced-motion layouts keep their item boxes extending past the content
  // edge, as the native reference and opening preview do.
  const slides = createSlides(host, {
    config, vertical, corner, clipContent: () => padsInline && !reduced(), onChange: () => rebuild(),
  }, initial?.elements);
  const { scroller, layer } = slides;
  let previewStyle = initial?.style;
  if (previewStyle) element.append(previewStyle);
  element.classList.toggle(`${prefix}--snap`, snap);
  element.style.setProperty(`--${config.prefix}-carousel-corner`, corner);
  if (padsInline) element.style.setProperty(`--${config.prefix}-carousel-padding`, `${padding}px`);
  // The scroller is the padded strip. 16dp sits on this element, on both sides.
  // Its clientWidth includes that padding, so the content box is clientWidth
  // minus the scroller's own padding, once. The inner track is not measured:
  // its width is already inside the padding.
  // https://m3.material.io/components/carousel/specs
  const contentBox = (): number => {
    if (previewSize !== undefined) return previewSize;
    const raw = vertical ? scroller.clientHeight : scroller.clientWidth;
    // A server DOM has no computed style, and a missing measurement is not a width.
    if (!padsInline || !(raw > 0)) return raw;
    const view = scroller.ownerDocument.defaultView;
    if (typeof view?.getComputedStyle !== "function") return raw;
    const style = view.getComputedStyle(scroller);
    const boxPadding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    return Math.max(0, raw - boxPadding);
  };
  // Clipped along the scroll axis only so the 3dp outward focus ring (+2dp
  // offset = 5dp) paints unclipped inside the container's 8dp block padding.
  scroller.style.overflowX = vertical ? "visible" : "clip";
  scroller.style.overflowY = vertical ? "clip" : "visible";
  scroller.style.touchAction = vertical ? "pan-x pinch-zoom" : "pan-y pinch-zoom";
  Object.assign(layer.style, { position: "relative", width: "100%", height: "100%" });

  const activeElement = (): Element | null =>
    (scroller.getRootNode?.() as Document | ShadowRoot | undefined)?.activeElement ?? null;
  const readRtl = (): boolean => !vertical && previewSize === undefined && window.getComputedStyle?.(scroller).direction === "rtl";

  let rtl = readRtl();
  let size = 0;
  let layout: Layout | null = null;
  let index = Math.max(0, config.initialSlide ?? CAROUSEL_DEFAULTS.INITIAL_SLIDE);
  let selected: SlideRecord | null = null;
  /** The records as they were laid out */
  let rows: SlideRecord[] = [];
  /** A movement reports its target, not the slides it passes. */
  let pending = false;
  /** Where the strip is, whatever the layout: a slide, and the share of the way to the next stop */
  let anchor: { record: SlideRecord; share: number } | null = null;
  let keyTarget: SlideRecord | null = null;
  let epoch = 0;
  /** The movement is the person's, and no focus tells of it */
  let told = true;
  /** A press has stopped the strip: where it rests, the focus is in view */
  let caught = false;

  const sign = (): number => rtl ? -1 : 1;
  const select = (next: number): void => {
    const changed = next !== index;
    index = next;
    selected = slides.records[index] ?? null;
    if (changed) host.emit(CAROUSEL_EVENTS.CHANGE, { value: index });
  };
  const indexAt = (stop: number): number => layout!.stops.indexAt(stop, index);

  const leadingBand = (): number =>
    layout && variant === CAROUSEL_VARIANTS.UNCONTAINED && !layout.stops.bounds && snap && padding > 0 ? padding : 0;
  const restClip = (): number => {
    const band = leadingBand();
    if (!band) return 0;
    if (previewSize === undefined) {
      if (core.moving() || core.tracking() || core.wheeling()) return 0;
      const position = core.position();
      if (Math.abs(position - layout!.stops.nearest(position)) > REST_DISTANCE) return 0;
    }
    return band;
  };
  const draw = (): void => {
    if (!layout) return;
    // The focused slide stays in the page, with one on each side for Tab to go to.
    const focused = slides.recordOf(activeElement());
    const beside = (way: number): SlideRecord | undefined => {
      const { records } = slides;
      if (!focused) return undefined;
      return records[layout!.stops.bounds ? focused.index + way : (focused.index + way + records.length) % records.length];
    };
    const pins = focused || keyTarget ? [focused, beside(-1), beside(1), keyTarget] : [];
    const changed = slides.draw(layout, core.position(), sign(), pins,
      previewSize === undefined ? undefined : { limit: SERVER_WINDOW, index }, restClip(), size);
    // Not under a keyboard's focus: the slide it goes to must be read at once.
    if (changed && !focused?.element!.matches(":focus-visible") && (core.moving() || core.tracking())) layer.setAttribute("aria-busy", "true");
  };
  /**
   * A focused slide the strip has left gives the focus to the one it rests on,
   * and the focus tells of it. Returns whether the focus went there.
   */
  const handOver = (): boolean => {
    const focused = slides.recordOf(activeElement());
    const target = selected?.element;
    if (!layout || !focused || !target || focused === selected) return false;
    draw();
    // A pixel of it in the strip is enough. told[0] and told[1] are the painted
    // keyline inside the box, so full-screen's clip is counted as it paints.
    const at = focused.told;
    if (at && !at[3] && Number.isFinite(at[1]) && Math.min(at[0] + at[1], size) - Math.max(at[0], 0) >= 1) return false;
    const previous = keyTarget;
    keyTarget = selected;
    ignorePointerFocus = false;
    try {
      target.focus({ preventScroll: true });
    } finally {
      keyTarget = previous;
    }
    draw();
    return target.contains(activeElement());
  };
  /** Nothing moves any more. */
  const settled = (): void => {
    pending = false;
    layer.removeAttribute("aria-busy");
    if (leadingBand()) draw();
    // Where a catch comes to rest, and there alone: anyone else's focus stays.
    if (caught) {
      caught = false;
      if (handOver()) told = true;
    }
    if (told || previewSize !== undefined) return;
    told = true;
    // What comes to rest at once does so before its slide is selected.
    queueMicrotask(() => {
      if (selected) announce(slides.nameOf(selected));
    });
  };
  const core = createScrollEngine({
    axis: vertical ? "y" : "x",
    track: trackFor(null),
    ...carouselPreset(() => layout, single, snap),
    onTarget: (target, cause) => {
      // API navigation already knows the exact slide, including shared stops.
      if (!layout || cause === "api") return;
      pending = core.moving();
      if (cause === "wheel") told = false;
      select(indexAt(target));
    },
    reducedMotion: reduced,
    connected: () => scroller.isConnected,
    onFrame: () => {
      draw();
      if (layout && !pending) select(indexAt(layout.stops.nearest(core.position())));
    },
    onRest: settled,
  });
  const announce = createAnnouncer(element);

  // ── Layout ──────────────────────────────────────────────────

  /** Remembers where the strip is as a slide and a share, which another layout keeps. */
  const hold = (): void => {
    if (!layout) return;
    const { stops } = layout;
    const position = core.position();
    if (selected && rows[index] && Math.abs(stops.of(index, position) - position) < 1) {
      anchor = { record: selected, share: 0 };
      return;
    }
    const stop = stops.before(position);
    const record = rows[stops.indexAt(stop, -1)];
    if (record) anchor = { record, share: (position - stop) / ((stops.next(stop, 1) ?? Infinity) - stop) };
  };

  /** Widths of an uncontained carousel whose items do not share one. Absent otherwise, so the shared layout is left as it is. */
  const itemWidths = (): number[] | undefined => {
    const { records } = slides;
    for (let i = 0; i < records.length; i++) {
      const width = records[i]!.slide.itemWidth;
      if (width == null || !(width > 0)) continue;
      const fallback = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
      return records.map((record) => {
        const item = record.slide.itemWidth;
        return item != null && item > 0 ? item : fallback;
      });
    }
    return undefined;
  };

  const rebuild = (measuredSize?: number, measuredRtl?: boolean): void => {
    hold();
    const moving = core.moving();
    const prevRtl = rtl;
    rtl = measuredRtl ?? readRtl();
    if (previewStyle && !vertical) slides.anchor(rtl);
    // measuredSize is already the scroller's content box. Reading it again
    // would take the padding off a second time.
    size = measuredSize ?? contentBox();
    const { records } = slides;
    const count = records.length;
    layout = createLayout({ config, variant, gap, padding, size, count, reduced: reduced(), loop: config.loop, widths: itemWidths() });
    rows = records.slice();
    // A slide stays selected wherever it moves.
    const before = index;
    index = selected && selected.index >= 0 ? selected.index : Math.min(index, Math.max(0, count - 1));
    selected = records[index] ?? null;
    slides.invalidate(!previewStyle && rtl !== prevRtl);
    const track = trackFor(layout);
    if (!count) slides.clear();
    if (!layout) {
      core.rebase(track, 0, "jump");
    } else {
      const { stops } = layout;
      const held = anchor && anchor.record.index >= 0 ? anchor : null;
      const at = stops.of(held ? held.record.index : index, 0);
      const position = at + (held ? held.share : 0) * ((stops.next(at, 1) ?? at) - at);
      const landing = pending ? stops.of(index, position) : null;
      if (core.tracking() || (moving && position !== landing)) {
        // What moves it goes on from there, at its speed, to its slide's stop.
        core.rebase(track, position, landing);
      } else {
        pending = true;
        core.rebase(track, position, "jump");
      }
    }
    if (layout && previewStyle) {
      previewStyle.remove();
      previewStyle = undefined;
    }
    if (index !== before) host.emit(CAROUSEL_EVENTS.CHANGE, { value: index });
  };
  const layoutObserverEntry: LayoutObserverEntry = {
    read: () => {
      const nextSize = contentBox();
      const nextRtl = readRtl();
      return nextSize !== size || nextRtl !== rtl ? { nextSize, nextRtl } : null;
    },
    apply: (nextSize, nextRtl) => {
      rebuild(nextSize, nextRtl);
    },
  };
  const resize = (): void => {
    const delta = layoutObserverEntry.read();
    if (delta) layoutObserverEntry.apply(delta.nextSize, delta.nextRtl);
  };

  // ── Movement ────────────────────────────────────────────────

  /** Goes to a slide, or moves a signed number of stops from it. */
  const go = (to: number, way = 0, tap = false): void => {
    epoch++;
    core.endInput();
    const count = slides.records.length;
    if (!count) return;
    resize();
    const endless = layout ? !layout.stops.bounds : !!config.loop;
    const target = endless && way ? (to + way + count) % count : Math.min(Math.max(to + way, 0), count - 1);
    if (layout) {
      const { stops } = layout;
      const near = core.destination();
      pending = true;
      core.scrollTo(endless && way ? stops.next(stops.of(to, near), way)! : stops.of(target, near), tap ? "tap" : "animate");
    } else anchor = null;
    select(target);
  };
  const goTo = (to: number): void => {
    // A page's own button is the person's, with the evidence of it; a timer is not.
    told = window.navigator?.userActivation?.isActive !== true;
    go(to);
  };
  const goBy = (way: number): void => {
    told = window.navigator?.userActivation?.isActive !== true;
    go(index, way);
  };

  // ── Keyboard and focus ──────────────────────────────────────

  // A pointer gesture moves focus to the slide under it, which is not the
  // keyboard's focus and does not scroll.
  let ignorePointerFocus = false;

  /** Focuses a slide, in the page or not, and returns whether it went there. */
  const focusOn = (record: SlideRecord, steps = 0, from = record.index): void => {
    const previousFocus = activeElement();
    const previousTarget = keyTarget;
    const before = epoch;
    let received = false;
    const mark = (): void => { received = true; };
    // The slide is put in the page before it is focused.
    keyTarget = record;
    draw();
    const slide = record.element;
    slide?.addEventListener("focus", mark, { capture: true, once: true });
    try {
      slide?.focus({ preventScroll: true });
    } finally {
      keyTarget = previousTarget;
      slide?.removeEventListener("focus", mark, true);
    }
    // The app may have sent this focus elsewhere, or gone to another slide.
    const focused = activeElement();
    if (record.index >= 0 && epoch === before &&
        (!slide || slide.contains(focused) || (!received && focused === previousFocus))) {
      // The focus tells of it.
      told = true;
      if (steps) go(from, steps);
      else go(record.index);
    }
    draw();
  };
  const handleKeyDown = (e: KeyboardEvent): void => {
    ignorePointerFocus = false;
    // A control inside a slide keeps its own keys, and the ones it has used.
    const origin = (e.composedPath?.()[0] ?? e.target) as Element | null;
    if (e.defaultPrevented || isTextEditable(origin) || keepsArrows(origin)) return;
    const from = slides.recordOf(e.target);
    if (!from) return;
    if (from.element && origin === from.element && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      from.element.click();
      return;
    }
    // M3: a horizontal carousel yields Up and Down to the page around it,
    // while a full-screen (vertical) one keeps them for its items.
    if (!vertical && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const target = tabNeighbor(element, e.key === "ArrowUp" ? -1 : 1);
      if (!target) return;
      e.preventDefault();
      target.focus();
      return;
    }
    resize();
    // Arrows are physical: the next slide is to the left of an RTL one.
    const forward = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
    const backward = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
    const { records } = slides;
    const count = records.length;
    const way = e.key === forward ? 1 : e.key === backward ? -1 : 0;
    const wraps = Boolean(way && layout && !layout.stops.bounds);
    let record: SlideRecord | undefined;
    let steps = 0;
    if (way) {
      for (let step = 1; step <= count; step++) {
        const raw = from.index + way * step;
        if (!wraps && (raw < 0 || raw >= count)) break;
        const candidate = records[wraps ? ((raw % count) + count) % count : raw];
        if (candidate && !candidate.slide.disabled) {
          record = candidate;
          steps = way * step;
          break;
        }
      }
    } else if (e.key === "Home") {
      record = records.find(r => !r.slide.disabled);
    } else if (e.key === "End") {
      for (let i = count - 1; i >= 0; i--) {
        if (!records[i]!.slide.disabled) {
          record = records[i];
          break;
        }
      }
    }
    if (!record || record === from) return;
    e.preventDefault();
    focusOn(record, steps, from.index);
  };
  const handleFocusIn = (e: FocusEvent): void => {
    const record = slides.recordOf(e.target);
    // A press may be a drag: its click selects.
    if (core.pressed() || (record && record === keyTarget)) return;
    if (ignorePointerFocus) {
      ignorePointerFocus = false;
      return;
    }
    if (record && record.index !== index) {
      told = true;
      go(record.index);
    }
    draw();
  };
  const handleFocusOut = (e: FocusEvent): void => {
    // A slide out of the window was in the page for its focus alone. While the
    // focus goes to another slide, that one must not leave the page either.
    if (!slides.recordOf(e.relatedTarget)) draw();
  };
  const handleClick = (e: MouseEvent): void => {
    const record = slides.recordOf(e.target);
    if (record && record.index !== index) go(record.index, 0, true);
  };

  // ── Hand and wheel ──────────────────────────────────────────

  let wheel = !!config.wheel;
  const detach = previewSize === undefined ? attachScrollInput(core, scroller, {
    sign,
    // A control that is moved or typed in keeps its gesture.
    takes: (target) => !!layout && !isTextEditable(target) && !keepsArrows(target),
    onPress: (_, primary) => {
      // The focus another button gives does not move the strip.
      ignorePointerFocus = !primary;
      if (!primary) return;
      pending = false;
      resize();
    },
    onCatch: (e) => {
      caught = true;
      // A mouse's focus comes while it is pressed, a finger's after its lift:
      // it is no choice either, and does not tell where the strip rests.
      if (e.pointerType !== "mouse") {
        ignorePointerFocus = true;
        told = false;
      }
    },
    onTap: (event, retarget) => {
      if (!retarget) return false;
      // The window sees a shadow host as the target. Find the slide in this
      // strip, including when a nested control received the release.
      const path = event.composedPath();
      if (!path.includes(scroller)) return false;
      const item = path.find(node => (node as Node).parentNode === layer);
      const record = slides.recordOf(item);
      caught = false;
      ignorePointerFocus = false;
      if (!record) {
        pending = true;
        return "resume";
      }
      go(record.index, 0, true);
      return;
    },
    onDrag: (dragging) => {
      if (dragging) {
        element.dataset.dragging = "true";
        told = false;
        if (leadingBand()) draw();
      } else {
        delete element.dataset.dragging;
        ignorePointerFocus = true;
      }
    },
    onWheel: () => {
      resize();
      if (!layout) return false;
      // A snapping turn reports its target through onTarget. A tail below
      // threshold must leave the pending selection and announcement alone.
      if (!snap) {
        pending = false;
        told = false;
      }
      return true;
    },
    crossWheel: () => {
      if (!wheel || vertical || !layout) return false;
      resize();
      return !!layout;
    },
    extent: () => size,
  }) : undefined;

  // ── Wiring ──────────────────────────────────────────────────

  const component = withLifecycle()(host);
  const resources = getCleanup(component);
  const clickOptions = { capture: true };
  const keyOptions = { capture: true };
  if (detach) {
    scroller.addEventListener("keydown", handleKeyDown);
    scroller.addEventListener("focusin", handleFocusIn);
    scroller.addEventListener("focusout", handleFocusOut);
    // After the input's: a drag's click does not get here.
    scroller.addEventListener("click", handleClick, clickOptions);
    // A Tab into the carousel has its keydown elsewhere.
    const keyboardWindow = window;
    const resetPointerFocus = (): void => { ignorePointerFocus = false; };
    keyboardWindow.addEventListener("keydown", resetPointerFocus, keyOptions);
    const motionTarget = reduceMotion?.addEventListener ? reduceMotion : null;
    const onMotionChange = (): void => rebuild();
    motionTarget?.addEventListener("change", onMotionChange);

    resources.add(() => {
      scroller.removeEventListener("keydown", handleKeyDown);
      scroller.removeEventListener("focusin", handleFocusIn);
      scroller.removeEventListener("focusout", handleFocusOut);
      scroller.removeEventListener("click", handleClick, clickOptions);
      keyboardWindow.removeEventListener("keydown", resetPointerFocus, keyOptions);
      motionTarget?.removeEventListener("change", onMotionChange);
    });

    const unobserveResize = observeResize(scroller, layoutObserverEntry);
    const unobserveDirection = observeDirection(scroller.ownerDocument ?? document, layoutObserverEntry);
    resources.add(() => {
      unobserveResize?.();
      unobserveDirection?.();
      detach();
    });
  }

  resources.add(() => {
    core.destroy();
    slides.destroy();
  });
  rebuild();
  if (previewSize !== undefined && layout) {
    // The detached server host cannot see the direction of the eventual document.
    // The preview stylesheet is server-only, installed on the SSR bridge.
    const alternate = variant === CAROUSEL_VARIANTS.UNCONTAINED ? null
      : createLayout({ config, variant, gap, padding, size: previewSize,
        count: slides.records.length, reduced: true, loop: config.loop, widths: itemWidths() });
    const previewLayout: CarouselPreviewLayout | undefined = vertical || variant === CAROUSEL_VARIANTS.UNCONTAINED ? undefined : {
      variant, gap, padding,
      itemWidth: config.itemWidth,
      minSmallItemWidth: config.minSmallItemWidth,
      maxSmallItemWidth: config.maxSmallItemWidth,
    };
    const preview = (globalThis as unknown as Record<symbol, { carousel?: { preview?: (
      alternate: Layout | null, records: SlideRecord[], index: number, vertical: boolean, configuredPrefix: string | undefined,
      layout?: CarouselPreviewLayout,
    ) => HTMLStyleElement | null } } | undefined>)[Symbol.for("mtrl.ssr")]
      ?.carousel?.preview?.(alternate, slides.records, index, vertical, config.prefix, previewLayout);
    if (preview) element.append(preview);
  }

  // The public API is the carousel's own; only what it calls is different.
  return Object.assign(component, {
    slides: slides.api,
    getCurrentSlide: () => index,
    getVariant: () => variant,
    next: () => goBy(1),
    prev: () => goBy(-1),
    goTo,
    setWheel: (on: boolean) => { wheel = on; },
  });
};
