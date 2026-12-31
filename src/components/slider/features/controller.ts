// src/components/slider/features/controller.ts
//
// The slider's behaviour in one module: the decorative track (withTracks), the
// pointer, keyboard and focus handlers, the controller state, and the public
// API. These were four files that each rebuilt the same facts -- the element
// lookups, the axis, the value's fraction of the range -- and the API was
// forwarded through three layers (the controller's `slider` object, the arrows
// getApiConfig built, and withAPI's wrappers). Merged, each fact is built once
// and the API is one set of functions.
import { SLIDER_EVENTS } from "../types";
import type {
  SliderColor,
  SliderComponent,
  SliderConfig,
  SliderEvents,
  SliderPointerEvent,
  SliderState,
  SliderStateComponent,
} from "../types";
import type { EventCallback } from "../../../core/state/emitter";
import { defaultConfig, sliderSizeClass } from "../config";
import { SLIDER_MEASUREMENTS, SLIDER_SIZES, type SliderSize } from "../constants";
import { PREFIX } from "../../../core/config";
import { cornerToken, type ShapeStep } from "../../../core/theme/shape";
import { setHTML } from "../../../core/dom/html";
import { setFormValue } from "../../../core/dom/form-value";
import { activeElementOf } from "../../../core/dom/focus";
import {
  arrowSign,
  bubbleTranslate,
  getAxis,
  handleTransform,
  isRtl,
  lengthOf,
  offsetAlong,
  type SliderAxis,
} from "./axis";

//=============================================================================
// TRACK GEOMETRY
//=============================================================================

/** The track height a size names; a number is a height itself. */
const getTrackHeight = (size?: SliderSize): number => {
  if (typeof size === "number") {
    return Math.max(size, SLIDER_SIZES.XS);
  }

  if (typeof size === "string" && size in SLIDER_SIZES) {
    return SLIDER_SIZES[size as keyof typeof SLIDER_SIZES];
  }

  return SLIDER_SIZES.XS; // Default to XS
};

/** The handle's height: 44dp at the two small sizes, else the track plus 12dp. */
const getHandleHeight = (size?: SliderSize): number => {
  const trackHeight = getTrackHeight(size);

  if (trackHeight <= SLIDER_SIZES.S) {
    return SLIDER_MEASUREMENTS.SMALL_HANDLE_HEIGHT;
  }

  return trackHeight + SLIDER_MEASUREMENTS.HANDLE_HEIGHT_OFFSET;
};

/**
 * Gets the track's outer corner radius for a size: 8 / 8 / 12 / 16 / 28 for
 * XS / S / M / L / XL (m3.material.io slider specs, Track shape). A numeric
 * size takes the radius of the named size it falls in.
 *
 * It is the corner a piece of track carries where it reaches an end of the
 * slider. The values sit on their own scale, HANDLE_END_INSET in from each end,
 * at every size.
 */
const getExternalTrackRadius = (size?: SliderSize): number => {
  const trackHeight = getTrackHeight(size);
  if (trackHeight <= SLIDER_SIZES.S) return 8;
  if (trackHeight <= SLIDER_SIZES.M) return 12;
  if (trackHeight <= SLIDER_SIZES.L) return 16;
  return 28;
};

/**
 * How far the handle's range — and with it every tick, the pointer's mapping and
 * the track's own pieces — stays from the track's two ends, at every size and
 * whether the slider is continuous or discrete. The owner's decision (2026-11-25)
 * that fixes it: the value span is 6 px in from each end, so at the minimum and
 * the maximum the handle sits 6 px from the track's end at every size. Compose
 * names the same space ActiveHandleLeadingSpace / ActiveHandleTrailingSpace at
 * 6.0 dp (SliderTokens.kt; the thumb-to-track gap, ThumbTrackGapSize, is that
 * token too).
 */
const HANDLE_END_INSET = 6;
// Historical Compose SliderTokens.kt, lines 25, 37, 39 and 57. The
// current M3 Slider table retains the 2dp baseline tick token.
const BASELINE_HANDLE_SIZE = 20;
const BASELINE_TRACK_HEIGHT = 4;
const BASELINE_TICK_SIZE = 2;
const handleEndInset = (config: SliderConfig) =>
  config.variant === "baseline" ? BASELINE_HANDLE_SIZE / 2 : HANDLE_END_INSET;

/** The steps of the track's corner radii (M3 shape scale: 8 / 12 / 16 / 28). */
const TRACK_STEPS: Record<number, ShapeStep> = { 8: "small", 12: "medium", 16: "large", 28: "extra-large" };

/**
 * Where a value sits along a track `width` wide, from its fraction of the range,
 * as CSS, so a handle stays in place when the track resizes. With no inset it
 * is the fraction across the whole track, which the track's own pieces use. With
 * the track's corner radius it insets every step, the first and the last
 * included: the handle centre lands on the stop, and the end stops sit in from
 * the pill (https://m3.material.io/components/sliders/guidelines — "The slider
 * handle snaps to the closest stop."). The handle always reads it this way, and
 * the track's pieces on a discrete slider.
 */
const trackPositionCss = (fraction: number, inset: number): string => {
  if (!inset) return `${fraction * 100}%`;
  // Rounded like alongCss: 6 * (1 - 0.4) is 3.5999999999999996 in binary.
  const offset = Math.round(inset * (1 - 2 * fraction) * 1e6) / 1e6;
  return `calc(${fraction * 100}% ${offset < 0 ? "-" : "+"} ${Math.abs(offset)}px)`;
};

/** A distance along the track: `f` of its length, plus `p` pixels. No measured width. */
type Along = { f: number; p: number };
const A0: Along = { f: 0, p: 0 };
const A1: Along = { f: 1, p: 0 };
const ap = (f: number, p: number): Along => ({ f, p });
const add = (a: Along, b: Along): Along => ap(a.f + b.f, a.p + b.p);
const sub = (a: Along, b: Along): Along => ap(a.f - b.f, a.p - b.p);
const px = (p: number): Along => ap(0, p);

/** A value's fraction of its range, clamped; an empty range has none. */
const fractionOf = (value: number, min: number, max: number): number =>
  min === max ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));

/**
 * `calc(40% - 8px)`, or a bare percent or pixel length. Rounded so `0.4 * 100`
 * stays `40`. A zero fraction is `0px` (the track tests read that), and a
 * negative pixel term is written ` - ` so a browser does not rewrite `+ -`.
 */
const alongCss = (a: Along, unit = "%"): string => {
  const pct = Math.round(a.f * 1e8) / 1e6;
  const p = Math.round(a.p * 1e6) / 1e6;
  if (pct === 0) return `${p}px`;
  if (p === 0) return `${pct}${unit}`;
  return `calc(${pct}${unit} ${p < 0 ? "-" : "+"} ${Math.abs(p)}px)`;
};

/**
 * Padding from the start of the piece that holds the inset icon: 6dp at M and L,
 * 8dp at XL (`md.comp.slider.medium` / `large` / `xlarge` `.icon.padding`). The
 * icon also needs that padding on the far side before it stays on a piece.
 */
const insetIconPadding = (trackHeight: number): number =>
  trackHeight >= SLIDER_SIZES.XL ? 8 : 6;

/** TrackInsideCornerSize: the 2dp corner a piece of track keeps at a handle gap. */
const INSIDE_CORNER = 2;

const centeredPosition = `--${PREFIX}-slider-centered-position`;
const registeredCenteredPosition = new WeakSet<Document>();

const registerCenteredPosition = (owner: Document): void => {
  const view = owner.defaultView as (Window & typeof globalThis) | null;
  if (!view?.CSS?.registerProperty || registeredCenteredPosition.has(owner)) return;
  try {
    view.CSS.registerProperty({ name: centeredPosition, syntax: "<length-percentage>", inherits: true, initialValue: "0px" });
  } catch (error) {
    if (!(error instanceof view.DOMException) || error.name !== "InvalidModificationError") throw error;
  }
  registeredCenteredPosition.add(owner);
};

/**
 * The stop indicator: 4dp across, its centre 6dp from the end of the track at
 * every size (m3.material.io/components/sliders/specs, Track — the diagram's 4
 * is the dot's diameter and its 6 the inset to the dot's centre).
 */
const STOP_INDICATOR_INSET = 6;
const STOP_INDICATOR_RADIUS = 2;

/** The handle's width: 4dp, halved while it is pressed or focused (PressedHandleWidth, FocusHandleWidth). */
const HANDLE_WIDTH = 4;
const NARROW_HANDLE_WIDTH = 2;

interface VisualState {
  value: number;
  secondValue: number | null;
  min: number;
  max: number;
  step: number;
  pressed?: boolean;
  activeHandle?: string | null;
}

/** What the track feature reads off the component it is handed. */
interface TracksHost {
  getClass: (name: string) => string;
  element: HTMLElement;
  // withDom installs it before withTracks runs.
  container: HTMLElement;
  handle?: HTMLElement;
  secondHandle?: HTMLElement;
  // Required, not optional: withStates installs appearance and withLifecycle
  // runs before both, so by the time withTracks is applied they are there.
  // setColor is reassigned here, wrapping the original, so it is writable.
  appearance: { setColor: (color: SliderColor) => void };
  getSize?: () => SliderSize;
  setSize?: (size: SliderSize) => void;
  // VisualState, not unknown: the producer below takes one, and under
  // strictFunctionTypes a host promising to call it with anything cannot
  // accept that.
  renderTracks?: (state?: VisualState) => void;
  setInsetIcon?: (icon: string, atMin?: string) => void;
  lifecycle: { destroy: () => void };
}

/** Decorative tracks and ticks. Handles and controller retain interaction ownership. */
export const withTracks =
  (config: SliderConfig) =>
  // Generic, so the accumulated pipeline type survives to the features after
  // this one. A concrete parameter type would erase it — the defect fixed in
  // text field's withDensity (#109).
  <C extends TracksHost>(component: C) => {
  const container: HTMLElement = component.container;
  const baseline = config.variant === "baseline";
  const centered = config.centered && !config.range;
  // The class is passed whole rather than assembled from a fragment. It was
  // `getClass(\`slider-${name}\`)`, which meant none of these five classes
  // appeared anywhere a reader -- or classes:check -- could find them, while
  // every call site passed a literal anyway.
  const element = (className: string, parent: HTMLElement) => {
    const node = document.createElement("div");
    node.className = component.getClass(className);
    parent.append(node);
    return node;
  };
  // The axis is read at each render: a right-to-left layout is known only once the
  // slider is in the document.
  let axis: SliderAxis = getAxis(config);
  // Horizontal sliders place parts with logical inset-inline-start so LTR and
  // RTL resolve identically on the server and after upgrade; vertical sliders
  // write physical top/bottom and clear the opposite side.
  const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" } as const;
  const at = (node: HTMLElement, position: string) => {
    if (axis.vertical) {
      node.style.insetInlineStart = "";
      node.style[opposite[axis.start]] = "";
      node.style[axis.start] = position;
    } else {
      node.style.insetInlineStart = position;
    }
  };
  const visual = element("slider__visual", container);
  visual.setAttribute("aria-hidden", "true");
  const track = element("slider__track", visual);
  const segments = Array.from({ length: 3 }, () => element("slider__segment", track));
  const ticks = Array.from({ length: 3 }, () => element("slider__ticks", visual));
  ticks[1].classList.add(component.getClass("slider__ticks--active"));
  const createTickPath = (layer: HTMLElement) => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("preserveAspectRatio", "none");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", String(baseline ? BASELINE_TICK_SIZE : 2 * STOP_INDICATOR_RADIUS));
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(path);
    layer.append(svg);
    return path;
  };
  let tickPaths: SVGPathElement[] | undefined;
  let tickGeometry = "";

  // Stop indicators at the start and the end of the inactive track: "all sliders have
  // stops at the end of the inactive track" (m3.material.io slider guidelines), so a
  // centred or range slider, whose track is inactive at both ends, carries both.
  const dots = [element("slider__dot", visual), element("slider__dot", visual)];
  dots[0].classList.add(component.getClass("slider__dot--start"));
  // The inset icon (M3 Expressive): one element, placed on whichever track can hold it.
  const insetIcon = element("slider__inset-icon", visual);
  insetIcon.hidden = true;
  let insetMarkup = { icon: config.insetIcon ?? "", atMin: config.insetIconAtMin ?? "" };
  let shownMarkup: string | null = null;
  let destroyed = false;
  let size = config.size ?? "XS";
  let state: VisualState = {
    value: config.value ?? 0, secondValue: config.secondValue ?? null,
    min: config.min ?? 0, max: config.max ?? 100, step: config.step ?? 1,
  };
  // The gap a piece of track keeps from the handle follows a *settled* state —
  // a focused handle, which narrows — and not the press: a press starts and ends
  // while the settle spring is still running, and re-rendering the pieces with a
  // 1 px change on the release restarts their width transition a frame after the
  // handle's left has started (WebKit runs the two apart), so the pieces and the
  // handle visibly leave step. The pressed handle still narrows; the gap stays.
  const narrowed = (which: "first" | "second") => {
    const handle = which === "first" ? component.handle : component.secondHandle;
    return !!handle?.classList.contains(component.getClass("slider__handle--focused"));
  };

  // Slider.kt drawTrack, horizontal and left to right.
  const render = (next?: VisualState) => {
    if (destroyed) return;
    if (next) state = { ...next };
    // Coincident range handles carry the with-overlap outline
    // (md.comp.slider.with-overlap.handle.outline.{width,color}).
    component.element.classList.toggle(
      component.getClass("slider--overlap"),
      !!config.range && state.secondValue !== null && state.secondValue === state.value,
    );
    axis = getAxis(config, isRtl(component.element));
    // Only the decisions that depend on the real length (an icon that fits) read
    // it. 0, on a server, keeps the calc: its sign is known without a width
    // except at a short end.
    const width = lengthOf(container.getBoundingClientRect(), axis) || 0;
    const corner = getExternalTrackRadius(size);
    // The pieces are split around the handle where it is drawn: the handle keeps
    // HANDLE_END_INSET from both ends whether the slider is continuous or has
    // ticks, so the gaps, the mask and the pointer's mapping follow that scale.
    const inset = handleEndInset(config);
    const fraction = (value: number) => fractionOf(value, state.min, state.max);
    // trackPosition, as a fraction plus pixels. The inset stays on at the ends,
    // so a segment that follows the handle stops on the same centre as the tick.
    const atValue = (value: number): Along => {
      const f = fraction(value);
      return ap(f, inset * (1 - 2 * f));
    };
    const cmp = (a: Along, b: Along): number =>
      width > 0 ? a.f * width + a.p - (b.f * width + b.p) : (a.f - b.f) || (a.p - b.p);
    // ThumbTrackGapSize is measured from the handle's edge, so it is half the handle's
    // current width plus 6dp from its centre.
    const gapOf = (which: "first" | "second"): Along =>
      baseline ? A0 : px((narrowed(which) ? NARROW_HANDLE_WIDTH : HANDLE_WIDTH) / 2 + SLIDER_MEASUREMENTS.HANDLE_GAP);
    const firstGap = gapOf("first");
    const secondGap = gapOf("second");
    // The corner each end of a piece carries: the outer radius where the piece
    // reaches an end of the track, the inside corner at a gap. The outer corner
    // reads the shape token with its px fallback, so a theme's corners reach these
    // inline styles. border-radius's order is top-left, top-right, bottom-right,
    // bottom-left, so the pair turns with the axis: a mirrored or vertical slider
    // puts the outer end elsewhere.
    const radiusOf = (start: Along, end: Along): string => {
      const outer = cornerToken(TRACK_STEPS[corner]!, corner, PREFIX), inside = `${INSIDE_CORNER}px`;
      const atStart = cmp(start, A0) === 0 ? outer : inside;
      const atEnd = cmp(end, A1) === 0 ? outer : inside;
      return {
        left: `${atStart} ${atEnd} ${atEnd} ${atStart}`,
        right: `${atEnd} ${atStart} ${atStart} ${atEnd}`,
        top: `${atStart} ${atStart} ${atEnd} ${atEnd}`,
        bottom: `${atEnd} ${atEnd} ${atStart} ${atStart}`,
      }[axis.start];
    };
    const first = atValue(state.value);
    const second = atValue(state.secondValue ?? state.max);
    let parts: [Along, Along, boolean][];
    let activeStart: Along, activeEnd: Along;
    if (config.centered) {
      // The active track runs from the centre to the handle, with the gap on the
      // handle's side only; the inactive track stops one gap before the centre.
      const zero = atValue(Math.min(state.max, Math.max(state.min, 0)));
      if (centered) {
        container.style.setProperty(`--${PREFIX}-slider-center`, alongCss(zero));
        container.style.setProperty(`--${PREFIX}-slider-inset`, `${inset}px`);
        container.style.setProperty(`--${PREFIX}-slider-gap`, `${firstGap.p}px`);
      }
      if (cmp(first, zero) >= 0) {
        activeStart = zero; activeEnd = first;
        parts = [[A0, sub(zero, firstGap), false], [zero, sub(first, firstGap), true], [add(first, firstGap), A1, false]];
      } else {
        activeStart = first; activeEnd = zero;
        parts = [[A0, sub(first, firstGap), false], [add(first, firstGap), zero, true], [add(zero, firstGap), A1, false]];
      }
    } else if (config.range && state.secondValue !== null) {
      const lowIsFirst = cmp(first, second) <= 0;
      const low = lowIsFirst ? first : second;
      const high = lowIsFirst ? second : first;
      const lowGap = lowIsFirst ? firstGap : secondGap;
      const highGap = lowIsFirst ? secondGap : firstGap;
      activeStart = low; activeEnd = high;
      parts = [[A0, sub(low, lowGap), false], [add(low, lowGap), sub(high, highGap), true], [add(high, highGap), A1, false]];
    } else {
      activeStart = A0; activeEnd = first;
      parts = [[A0, A0, false], [A0, sub(first, firstGap), true], [add(first, firstGap), A1, false]];
    }
    // The pieces stop at the ends' inset. Compose's drawTrack keeps a corner
    // threshold for the ends (Slider.kt drawTrack): a piece that would only fill
    // the inset before the first tick or after the last one is dropped, so an end
    // of track is the visual end. The threshold holds for every slider here,
    // because the handle keeps that inset whether or not there are ticks — a
    // stub beyond a handle at the maximum would otherwise hang past it.
    parts.forEach((part) => {
      if (cmp(part[0], A0) === 0 && cmp(part[1], px(inset)) <= 0) part[1] = part[0];
      else if (cmp(part[1], A1) === 0 && cmp(part[0], ap(1, -inset)) >= 0) part[1] = part[0];
    });
    // A pressed handle narrows to 2dp, and the track's gap is measured from the
    // handle's edge (SliderTokens.ThumbTrackGapSize, ActiveHandleLeadingSpace
    // 6dp): the piece beside it grows 1px toward the handle while the press
    // lasts. The growth is painted as a 1px box-shadow on the inner edge, not
    // written into left/width, so the pieces' settle spring for the value
    // change is not restarted — restarting it a frame after the handle's own
    // is the click desync #462 fixed.
    const pressedHandle = !baseline && state.pressed
      ? state.activeHandle === "second"
        ? config.range && state.secondValue !== null ? second : null
        : state.activeHandle === "first" ? first : null
      : null;
    const pressedGap = state.activeHandle === "second" ? secondGap : firstGap;
    const shadowFor = (side: string, colour: string): string => ({
      left: `-1px 0 0 0 ${colour}`, right: `1px 0 0 0 ${colour}`,
      top: `0 -1px 0 0 ${colour}`, bottom: `0 1px 0 0 ${colour}`,
    })[side] ?? "";
    segments.forEach((segment, index) => {
      const [start, end, active] = parts[index] ?? [A0, A0, false];
      const len = sub(end, start);
      const drawn = (width > 0 ? len.f * width + len.p < 0 : len.f < 0 || (len.f === 0 && len.p < 0)) ? A0 : len;
      at(segment, centered ? `var(--${PREFIX}-slider-segment-start, ${alongCss(start)})` : alongCss(start));
      segment.style[axis.size] = centered ? `var(--${PREFIX}-slider-segment-length, ${alongCss(drawn)})` : alongCss(drawn);
      if (baseline) {
        segment.style.borderRadius = `${BASELINE_TRACK_HEIGHT / 2}px`;
      } else if (axis.vertical) {
        segment.style.borderRadius = radiusOf(start, end);
      } else {
        const outer = cornerToken(TRACK_STEPS[corner]!, corner, PREFIX), inside = `${INSIDE_CORNER}px`;
        const atStart = cmp(start, A0) === 0 ? outer : inside;
        const atEnd = cmp(end, A1) === 0 ? outer : inside;
        segment.style.borderStartStartRadius = atStart;
        segment.style.borderEndStartRadius = atStart;
        segment.style.borderStartEndRadius = atEnd;
        segment.style.borderEndEndRadius = atEnd;
      }
      // The piece ending where the pressed gap begins grows toward its end; the
      // piece starting where it ends grows toward its start.
      const colour = active ? `var(--${PREFIX}-slider-track-color)` : `var(--${PREFIX}-slider-inactive-track-color)`;
      const hasLength = cmp(end, start) > 0;
      const growEnd = hasLength && pressedHandle !== null && cmp(end, sub(pressedHandle, pressedGap)) === 0;
      const growStart = hasLength && pressedHandle !== null && cmp(start, add(pressedHandle, pressedGap)) === 0;
      segment.style.boxShadow = growEnd
        ? shadowFor(opposite[axis.start], colour)
        : growStart
          ? shadowFor(axis.start, colour)
          : "";
      segment.classList.toggle(component.getClass("slider__segment--active"), active);
    });
    // Only non-empty inactive track ends get stops when there are no ticks.
    dots[0].hidden = baseline || !!config.ticks || cmp(parts[0][1], parts[0][0]) <= 0;
    dots[1].hidden = baseline || !!config.ticks || cmp(parts[2][1], parts[2][0]) <= 0;
    at(dots[0], alongCss(px(STOP_INDICATOR_INSET - STOP_INDICATOR_RADIUS)));
    at(dots[1], alongCss(ap(1, -(STOP_INDICATOR_INSET + STOP_INDICATOR_RADIUS))));
    placeInsetIcon(parts, width);
    const discrete = !!config.ticks && state.step > 0 && state.max > state.min;
    ticks.forEach(tick => { tick.hidden = !discrete; });
    if (discrete) {
      const steps = (state.max - state.min) / state.step;
      const lastStep = Math.floor(steps);
      const last = atValue(state.min + lastStep * state.step);
      const lastFraction = Number.isFinite(steps) ? fraction(state.min + lastStep * state.step) : 1;
      // Normalised 0..1000 viewBox spanning [firstTick, lastTick] from inline-start
      // (or vertical axis.start), with non-scaling-stroke keeping each dot a 4px
      // circle without a measured width. Uniform steps are symmetric inside
      // [firstTick, lastTick], so inset-inline-start mirrors horizontal RTL
      // automatically (both dir="rtl" and CSS-inherited direction: rtl) on server
      // and client alike.
      const svgBounds = window.getComputedStyle(visual);
      const tickLength = parseFloat(axis.vertical ? svgBounds.height : svgBounds.width) || 0;
      const span = tickLength > 0 ? tickLength - 2 * inset : 1024;
      // Dots closer than a quarter pixel overlap. Sample dense steps at
      // bounded intervals and always retain both ends of the run.
      const budget = Math.max(1, Math.ceil(Math.abs(span * lastFraction) * 4));
      const stride = Math.max(1, Math.ceil(lastStep / budget));
      const finite = Number.isFinite(steps);
      const count = finite ? Math.ceil(lastStep / stride) : budget;
      const anchor = axis.vertical ? axis.start : "inset-inline-start";
      const across = axis.vertical ? "left" : "top";
      const unit = axis.vertical ? "cqh" : "cqw";
      const single = count === 0 || lastFraction <= 0;
      const extent = single ? "2px" : alongCss(ap(lastFraction, -2 * inset * lastFraction), unit);
      const geometry = `${anchor}/${state.min}/${state.max}/${state.step}/${count}`;
      if (geometry !== tickGeometry) {
        tickGeometry = geometry;
        // The clipped windows below size their SVGs against the full track.
        visual.style.containerType = "size";
        const dots = [];
        if (single) {
          dots.push("M1 1h0");
        } else {
          for (let index = 0; index <= count; index++) {
            const along = +((index / count) * 1000).toFixed(4);
            dots.push(axis.vertical ? `M1 ${along}h0` : `M${along} 1h0`);
          }
        }
        const path = dots.join("");
        const viewBox = single ? "0 0 2 2" : axis.vertical ? "0 0 2 1000" : "0 0 1000 2";
        tickPaths ??= ticks.map(createTickPath);
        tickPaths.forEach(tick => {
          (tick.parentNode as SVGSVGElement).setAttribute("viewBox", viewBox);
          tick.setAttribute("d", path);
        });
      }

      // Each handle gap touches an endpoint of the active interval. The gaps
      // and the active interval therefore leave at most three visible windows.
      // Clip those windows with logical insets so the paint follows the SVG
      // in inherited RTL, including while the host is still on the server.
      const lastEdge = add(last, px(2));
      const activeNear = sub(activeStart, px(2));
      const activeFar = add(activeEnd, px(2));
      const activeFrom = [A0, activeNear];
      const activeTo = [A1, lastEdge, activeFar];
      const inactiveBefore = [A1, lastEdge, activeNear];
      const inactiveAfter = [A0, activeFar];
      const thumbRadius = baseline ? px(BASELINE_HANDLE_SIZE / 2) : null;
      const handles: [Along, Along][] = [[first, thumbRadius ?? firstGap]];
      if (config.range && state.secondValue !== null) handles.push([second, thumbRadius ?? secondGap]);
      for (const [center, gap] of handles) {
        const start = sub(center, gap);
        const end = add(center, gap);
        inactiveBefore.push(start);
        inactiveAfter.push(end);
        if (cmp(center, activeStart) === 0) activeFrom.push(end);
        else activeTo.push(start);
      }
      const windows: [Along[], Along[]][] = [
        [inactiveAfter, [A1, lastEdge]],
        [activeFrom, activeTo],
        [[A0], inactiveBefore],
      ];
      const bound = (which: "min" | "max", edges: Along[], units = "%"): string => edges.length === 1
        ? alongCss(edges[0]!, units)
        : `${which}(${edges.map(edge => alongCss(edge, units)).join(", ")})`;
      windows.forEach(([starts, ends], index) => {
        const start = bound("max", starts);
        const end = bound("min", ends);
        ticks[index]!.style.cssText = `position:absolute;inset:auto;${anchor}:${start};${across}:0;${axis.cross}:100%;${axis.size}:max(0px, calc(${end} - ${start}));overflow:hidden`;
        const svg = tickPaths![index]!.parentNode as SVGSVGElement;
        const svgStart = inset - (single ? 1 : 0);
        const offset = bound("max", starts, unit);
        svg.setAttribute("style", `position:absolute;${anchor}:calc(${svgStart}px - ${offset});${across}:0;${axis.cross}:100%;${axis.size}:${extent};overflow:visible`);
      });
    }
  };
  // Standard sliders at M, L and XL only (m3.material.io/components/sliders/specs:
  // 24 / 24 / 32dp, padding 6 / 6 / 8dp). The icon sits that padding from the start
  // of the active track, and moves to the inactive track when the active one is
  // shorter than the icon plus that padding on both sides
  // (m3.material.io/components/sliders/guidelines).
  function placeInsetIcon(parts: [Along, Along, boolean][], width: number) {
    const trackHeight = getTrackHeight(size);
    const eligible = !baseline && !config.range && !config.centered && trackHeight >= SLIDER_SIZES.M;
    const markup = state.value <= state.min && insetMarkup.atMin ? insetMarkup.atMin : insetMarkup.icon;
    const iconSize = trackHeight >= SLIDER_SIZES.XL ? 32 : 24;
    const padding = insetIconPadding(trackHeight);
    const room = iconSize + 2 * padding;
    const fits = (len: Along) =>
      width > 0 ? len.f * width + len.p >= room : len.f > 0 || (len.f === 0 && len.p >= room);
    const onActive = fits(sub(parts[1][1], parts[1][0]));
    const onInactive = !onActive && fits(sub(parts[2][1], parts[2][0]));
    insetIcon.hidden = !eligible || !markup || (!onActive && !onInactive);
    if (insetIcon.hidden) return;
    if (markup !== shownMarkup) {
      setHTML(insetIcon, markup);
      shownMarkup = markup;
    }
    insetIcon.style.width = insetIcon.style.height = `${iconSize}px`;
    at(insetIcon, alongCss(add(onActive ? parts[1][0] : parts[2][0], px(padding))));
    insetIcon.classList.toggle(component.getClass("slider__inset-icon--inactive"), onInactive);
  }
  component.setInsetIcon = (icon: string, atMin = "") => {
    if (destroyed) return;
    insetMarkup = { icon, atMin };
    render();
  };

  const setSize = (next: SliderSize) => {
    if (destroyed) return;
    // The root's size modifier follows the size: it kept the one from config,
    // so a slider made at M and set to XL wore both.
    const previous = sliderSizeClass(size), current = sliderSizeClass(next);
    if (previous) component.element.classList.remove(previous);
    if (current) component.element.classList.add(current);
    size = next;
    const handleHeight = baseline ? BASELINE_HANDLE_SIZE : getHandleHeight(size);
    // Sizes are thicknesses: across the axis. A vertical slider's length is its CSS height.
    container.style[axis.cross] = `${Math.max(handleHeight, SLIDER_MEASUREMENTS.MIN_HEIGHT)}px`;
    track.style[axis.cross] = `${baseline ? BASELINE_TRACK_HEIGHT : getTrackHeight(size)}px`;
    for (const handle of [component.handle, component.secondHandle]) {
      if (handle) handle.style[axis.cross] = `${handleHeight}px`;
    }
    // The value indicator sits 12dp above the handle's top, so it reads the height.
    component.element.style.setProperty(`--${PREFIX}-slider-handle-height`, `${handleHeight}px`);
    render();
  };
  component.renderTracks = render;
  component.setSize = setSize;
  component.getSize = () => size;
  const setColor = component.appearance.setColor;
  component.appearance.setColor = (color: SliderColor) => {
    if (destroyed) return;
    setColor.call(component.appearance, color);
    config.color = color;
  };
  setSize(size);
  const resize = () => { if (!destroyed) render(); };
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
  if (observer) observer.observe(container);
  else window.addEventListener("resize", resize);
  const destroy = component.lifecycle.destroy;
  component.lifecycle.destroy = () => {
    if (destroyed) return;
    destroyed = true;
    observer?.disconnect();
    if (!observer) window.removeEventListener("resize", resize);
    destroy.call(component.lifecycle);
  };
  return component;
};

//=============================================================================
// THE CONTROLLER
//=============================================================================

/**
 * What the controller reads off the component it is handed. `SliderStateComponent`
 * names the DOM and the pieces the pipeline installs; the rest are the managers
 * withStates, withTextLabel, withIcon and withTracks put there.
 */
interface ControllerHost extends SliderStateComponent {
  // withStates installs the whole manager; SliderStateComponent keeps only the
  // half the visual checks read.
  disabled: {
    enable: () => unknown;
    disable: () => unknown;
    isDisabled: () => boolean;
  };
  appearance: {
    setColor: (color: SliderColor) => void;
    getColor: () => string;
    showTicks: (show: boolean) => void;
    showCurrentValue: (show: boolean) => void;
  };
  label?: { setText: (text: string) => unknown; getText: () => string };
  icon: { setIcon: (html: string) => unknown; getIcon: () => string };
  setSize?: (size: SliderSize) => void;
  setInsetIcon?: (icon: string, atMin?: string) => void;
  // EventCallback, the emitter's own callback type: withEvents' generic `on`
  // is instantiated with it, so the two signatures meet exactly.
  on?: (event: string, handler: EventCallback) => unknown;
  off?: (event: string, handler: EventCallback) => unknown;
}

/**
 * The x or y coordinate of whichever kind of pointer event this is.
 *
 * `"touches" in e` is a real type guard where `e.type.includes("touch")` is
 * only a string test, so the branches below could not be narrowed. Every
 * caller is a down or a move, where the touch list is non-empty.
 */
const clientXOf = (e: SliderPointerEvent): number =>
  "touches" in e ? e.touches[0].clientX : e.clientX;
const clientYOf = (e: SliderPointerEvent): number =>
  "touches" in e ? e.touches[0].clientY : e.clientY;

// A range may also carry the public centered class, but only a single
// handle drives the shared position used to animate through zero.
const setSettling = (component: ControllerHost, config: SliderConfig, active: boolean): void => {
  const classes = component.element.classList;
  classes.toggle(component.getClass("slider--settling"), active);
  if (config.centered && !config.range) {
    classes.toggle(component.getClass("slider--centered-motion"), active);
  }
};

/**
 * Add controller functionality to slider component
 * Manages state, events, user interactions, and UI rendering
 *
 * @param config Slider configuration
 * @returns Component enhancer with slider controller functionality
 */
export const withController =
  (config: SliderConfig, getComponent: () => SliderComponent) =>
  // Generic, so the accumulated pipeline type survives to whatever follows.
  // There used to be a `if (!component.element)` guard here, warning and
  // returning the component untouched: withElement runs before this in the
  // only pipe that calls it, so it could not fire, and an early return makes
  // the return type a union that collapses to C.
  <C extends ControllerHost>(component: C) => {
  // Initialize state with current config
  const max = config.max !== undefined ? config.max : 100;
  const state: SliderState = {
    value: config.value !== undefined ? config.value : 0,
    // A range slider's second value defaults to max, which is what withDom
    // already renders the second handle at. The two disagreed: the handle went
    // up with `aria-valuenow="100"` while the state said null, so the component
    // gave three answers at once -- the picture said 20 to 100, the screen
    // reader said 20 to 100, and getSecondValue() said there was no second
    // value. Outside a range there is genuinely no second handle, so null.
    secondValue:
      config.secondValue !== undefined
        ? config.secondValue
        : config.range
          ? max
          : null,
    min: config.min !== undefined ? config.min : 0,
    max,
    step: config.step !== undefined ? config.step : 1,
    dragging: false,
    pressed: false, // Track if handle is pressed (mouse down)
    activeHandle: null, // Track which handle is active (null, 'first', 'second')
    activeBubble: null,
    valueHideTimer: null,
  };

  /**
   * Reports a slider event. The payload carries the final component (the one
   * createSlider returns), which is why it is resolved when the event fires.
   */
  const emitEvent = (eventName: string, originalEvent: Event | null = null) => {
    const eventData = {
      slider: getComponent(),
      value: state.value,
      secondValue: state.secondValue,
      originalEvent,
      preventDefault: () => {
        eventData.defaultPrevented = true;
      },
      defaultPrevented: false,
    };

    component.emit(eventName, eventData);
    return eventData;
  };

  //=============================================================================
  // UI RENDERING FUNCTIONS
  //=============================================================================

  // Every value position, on either slider kind and at every size, is
  // HANDLE_END_INSET in from the track's ends (see that constant): the handle,
  // the ticks and the pointer's mapping share the one scale. Read at each use: a
  // right-to-left layout is known only once the slider is placed.
  const axisNow = () => getAxis(config, isRtl(component.element));
  const inset = () => handleEndInset(config);

  // The handle (and its bubble) sits on that scale, so at min and max its centre
  // is 6 px from the track's end and lands on the first and the last tick of a
  // discrete slider. The pieces span the whole track; the end threshold below
  // drops a piece that would only fill that inset.
  const visualPosition = (value: number) =>
    trackPositionCss(fractionOf(value, state.min, state.max), inset());

  /**
   * Gets slider value from a position on the track
   * Maps from pixel position to slider value
   */
  const getValueFromPosition = (position: number): number => {
    const { handle, container } = component;

    if (!handle || !container) return state.min;

    try {
      const containerRect = container.getBoundingClientRect();
      const range = state.max - state.min;

      // The inverse of trackPositionCss: a discrete slider reads that inset scale,
      // and a pointer past either end clamps to the first or last step.
      // `position` is a client coordinate on the slider's axis.
      const edge = inset();
      const axis = axisNow();
      const span = lengthOf(containerRect, axis) - 2 * edge;
      const along = offsetAlong(position, containerRect, axis) - edge;
      const fraction = span > 0 ? Math.max(0, Math.min(1, along / span)) : 0;

      return state.min + fraction * range;
    } catch (error) {
      console.warn("Error calculating value from position:", error);
      return state.min;
    }
  };

  /**
   * Rounds a value to the nearest step
   * Used for discrete sliders
   */
  const roundToStep = (value: number): number => {
    const step = state.step;
    if (!step || step <= 0) return value;

    const steps = Math.round((value - state.min) / step);
    return state.min + steps * step;
  };

  /**
   * Clamps a value between min and max
   * Ensures values stay within valid range
   */
  const clamp = (value: number, min = state.min, max = state.max): number =>
    Math.min(Math.max(value, min), max);

  /**
   * Updates handle and bubble positions
   * Positions elements according to current state values
   */
  const updateHandlePositions = () => {
    const { handle, container, valueBubble, secondHandle, secondValueBubble } = component;

    if (!handle || !container) return;

    // Along the axis the position; across it the handle is centred on the track,
    // which the stylesheet does for a vertical slider.
    const axis = axisNow();
    const centered = config.centered && !config.range;
    if (centered) {
      registerCenteredPosition(container.ownerDocument);
      container.style.setProperty(centeredPosition, visualPosition(state.value));
    }
    // Along the axis the position, clearing the side an earlier render or withDom
    // wrote: across a vertical track the stylesheet centres the element, and the
    // value indicator's stylesheet anchors it on the left, which RTL undoes.
    const handleOffset = handleTransform(axis);
    const bubbleOffset = bubbleTranslate(axis);
    const place = (element: HTMLElement, value: number, property: "transform" | "translate", offset: string) => {
      const position = centered ? `var(${centeredPosition})` : visualPosition(value);
      if (axis.vertical) {
        element.style.insetInlineStart = "";
        element.style[axis.start] = position;
        element.style[property] = offset;
      } else {
        element.style.insetInlineStart = position;
        element.style[property] = property === "transform" ? "" : offset;
      }
    };
    place(handle, state.value, "transform", handleOffset);
    if (valueBubble) place(valueBubble, state.value, "translate", bubbleOffset);

    // Update second handle if range slider
    if (config.range && secondHandle && state.secondValue !== null) {
      place(secondHandle, state.secondValue, "transform", handleOffset);
      if (secondValueBubble) place(secondValueBubble, state.secondValue, "translate", bubbleOffset);
    }

    // The pressed handle narrows to 2dp (PressedHandleWidth) for as long as the
    // press lasts, whichever part of the slider it landed on: a press on the
    // track is a press on the slider, and the handle it moves is the one that
    // shows it. The stylesheet's `:active` only reaches a press on the handle
    // itself, and `--dragging` waits for the drag threshold to pass.
    const pressedClass = component.getClass("slider__handle--pressed");
    handle.classList.toggle(pressedClass, !!state.pressed && state.activeHandle === "first");
    if (secondHandle) {
      secondHandle.classList.toggle(pressedClass, !!state.pressed && state.activeHandle === "second");
    }

    // Update ARIA attributes
    updateHandleAria(handle, state.value);
    if (config.range && secondHandle && state.secondValue !== null) {
      updateHandleAria(secondHandle, state.secondValue);
      // Each handle of a range can go only as far as the other, and says so.
      handle.setAttribute("aria-valuemax", String(state.secondValue));
      secondHandle.setAttribute("aria-valuemin", String(state.value));
    }
  };

  /**
   * Syncs a handle's current value attributes; aria-valuetext only
   * carries a custom valueFormatter's text (the default adds nothing).
   */
  const updateHandleAria = (handleElement: HTMLElement, value: number) => {
    handleElement.setAttribute("aria-valuenow", String(value));
    if (
      config.valueFormatter &&
      config.valueFormatter !== defaultConfig.valueFormatter
    ) {
      handleElement.setAttribute("aria-valuetext", config.valueFormatter(value));
    }
  };

  /**
   * Updates value bubble content
   * Applies formatting to displayed values
   */
  const updateValueBubbles = () => {
    const { valueBubble, secondValueBubble } = component;

    if (!valueBubble) return;

    const formatter = config.valueFormatter || ((value) => value.toString());
    valueBubble.textContent = formatter(state.value);

    if (config.range && secondValueBubble && state.secondValue !== null) {
      secondValueBubble.textContent = formatter(state.secondValue);
    }
  };

  const valueVisibleClass = component.getClass("slider__value--visible");
  const showValueBubble = (
    bubbleElement: HTMLElement | null | undefined,
    show: boolean,
  ): void => {
    if (!bubbleElement || (show && !config.showValue)) return;

    bubbleElement.classList.toggle(valueVisibleClass, show);
  };

  /**
   * Renders all UI elements to match current state
   * Central method for keeping UI in sync with state
   */
  // A value change that does not follow a pointer settles on the default spatial
  // spring; the stylesheet animates only while the root carries `--settling`, so a
  // drag and a layout render (the first one, a resize) move nothing.
  // The timer is the spring's duration, by design: it takes the class off again.
  const SETTLE_MS = 450; // spring-default-spatial-duration
  let rendered: { value: number; secondValue: number | null } | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  const settle = (entering: boolean) => {
    const changed = rendered !== null &&
      (rendered.value !== state.value || rendered.secondValue !== state.secondValue);
    rendered = { value: state.value, secondValue: state.secondValue };
    // Both positions must reach the new value before a hidden indicator enters.
    if (state.dragging || entering) {
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = null;
      setSettling(component, config, false);
      return;
    }
    if (!changed) return;
    setSettling(component, config, true);
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      setSettling(component, config, false);
    }, SETTLE_MS);
  };

  const render = (entering = false) => {
    try {
      settle(entering);
      updateHandlePositions();
      updateValueBubbles();

      // Every path that moves the slider ends here — drag, keyboard, both
      // setters whether or not they trigger an event, and min/max clamping —
      // so this is the one place the submitted value has to be kept in step.
      if (component.formFields) {
        setFormValue(component.formFields[0], String(state.value));
        if (state.secondValue !== null) {
          setFormValue(component.formFields[1], String(state.secondValue));
        }
      }

      // Trigger track redraw if available
      if (component.renderTracks) {
        // Pass the current state directly to track
        component.renderTracks(state);
      }
    } catch (error) {
      console.warn("Error rendering UI:", error);
    }
  };

  //=============================================================================
  // EVENT HANDLERS
  //=============================================================================

  // The coordinate along the slider's axis: y for a vertical slider.
  const pointerOf = config.orientation === "vertical" ? clientYOf : clientXOf;
  // The values a handle may take: a range handle stops at the other one.
  const rangeBounds = (isSecondHandle: boolean): [number, number] =>
    !config.range || state.secondValue === null
      ? [state.min, state.max]
      : isSecondHandle
        ? [state.value, state.max]
        : [state.min, state.secondValue];

  const { container, handle, valueBubble, secondHandle, secondValueBubble } = component;
  const handleFor = (second: boolean) => (second ? secondHandle : handle) ?? null;
  const bubbleFor = (second: boolean) => (second ? secondValueBubble : valueBubble) ?? null;
  const disabled = () => !!component.disabled?.isDisabled();

  // Track whether a real drag has started
  let hasActualDragStarted = false;
  let initialX = 0;
  const DRAG_THRESHOLD = 3;

  // Last focused handle tracker for keyboard navigation
  let lastFocusedHandle: HTMLElement | null = null;

  // Bubble management
  const clearBubbleHideTimer = () => {
    if (state.valueHideTimer) {
      clearTimeout(state.valueHideTimer);
      state.valueHideTimer = null;
    }
  };

  const hideAllBubbles = () => {
    clearBubbleHideTimer();
    if (valueBubble) showValueBubble(valueBubble, false);
    if (secondValueBubble) showValueBubble(secondValueBubble, false);
  };

  const showActiveBubble = (bubble: HTMLElement | null) => {
    clearBubbleHideTimer();
    if (valueBubble !== bubble) showValueBubble(valueBubble, false);
    if (secondValueBubble !== bubble) showValueBubble(secondValueBubble, false);
    if (!bubble || !config.showValue) return false;

    const entering = !bubble.classList.contains(valueVisibleClass);
    showValueBubble(bubble, true);
    return entering;
  };

  const hideActiveBubble = (bubble: HTMLElement | null, delay = 0) => {
    clearBubbleHideTimer();
    if (!bubble || !config.showValue) return;

    // A timer by design: the value label lingers after a release or a blur so
    // it can still be read. Cleared on the next show and on destroy.
    if (delay > 0) {
      state.valueHideTimer = setTimeout(() => {
        showValueBubble(bubble, false);
      }, delay);
    } else {
      showValueBubble(bubble, false);
    }
  };

  // Focus management
  const clearKeyboardFocus = () => {
    // Clear local focus indicators
    if (handle)
      handle.classList.remove(
        `${component.getClass("slider__handle")}--focused`,
      );
    if (secondHandle)
      secondHandle.classList.remove(
        `${component.getClass("slider__handle")}--focused`,
      );

    // Clear any focus indicator this slider still carries.
    //
    // This used to sweep the whole document, which stripped the focus ring
    // from every other slider on the page: touching one slider made a keyboard
    // user lose the indicator telling them where they were in another. It is
    // also redundant for this slider's own handles, which the two lines above
    // already clear.
    try {
      const focusClass = component.getClass("slider__handle--focused");
      component.element
        .querySelectorAll(`.${focusClass}`)
        .forEach((el: Element) => {
          el.classList.remove(focusClass);
        });

      // Only blur a handle belonging to this slider. Blurring on the strength
      // of a class name alone took focus off another component's handle.
      const active = activeElementOf(component.element) as HTMLElement | null;
      if (
        active &&
        component.element.contains(active) &&
        active.classList.contains(component.getClass("slider__handle"))
      ) {
        active.blur();
      }
    } catch (error) {
      console.warn("Error clearing keyboard focus:", error);
    }
  };

  // The document follows a pointer until it is released; both a handle press
  // and a track press start it, and both used to write the four lines out.
  const followPointer = () => {
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("touchmove", handleMouseMove, { passive: false });
    document.addEventListener("touchend", handleMouseUp);
    // A cancelled touch is a release: without it the handle would stay pressed.
    document.addEventListener("touchcancel", handleMouseUp);
  };
  const stopFollowing = () => {
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);
    document.removeEventListener("touchmove", handleMouseMove);
    document.removeEventListener("touchend", handleMouseUp);
    document.removeEventListener("touchcancel", handleMouseUp);
  };

  /**
   * Handle mouse/touch down on a handle
   */
  const handleHandleMouseDown = (
    e: SliderPointerEvent,
    isSecondHandle = false,
  ) => {
    // Check if disabled
    if (disabled()) {
      return;
    }

    // Only preventDefault for mouse events to allow passive touchstart
    if (e.type === "mousedown") {
      e.preventDefault();
    }
    e.stopPropagation();

    clearKeyboardFocus();

    // Capture initial position
    initialX = pointerOf(e);

    // Setup drag state
    state.dragging = false;
    state.pressed = true; // Set pressed state immediately
    hasActualDragStarted = false;
    state.activeHandle = isSecondHandle ? "second" : "first"; // Track which handle
    state.activeBubble = bubbleFor(isSecondHandle);

    // Show bubble immediately
    const entering = showActiveBubble(state.activeBubble);

    // Add global event listeners
    followPointer();

    render(entering);
    emitEvent(SLIDER_EVENTS.START, e);
  };

  /**
   * Handle mouse/touch down on the track
   */
  const handleTrackMouseDown = (e: SliderPointerEvent) => {
    // Check if disabled
    if (disabled() || !container) {
      return;
    }

    // Only preventDefault for mouse events to allow passive touchstart
    if (e.type === "mousedown") {
      e.preventDefault();
    }
    clearKeyboardFocus();

    // Determine which handle to move
    let isSecondHandle = false;

    try {
      const position = pointerOf(e);

      // Calculate value at click position and apply constraints
      let newValue = getValueFromPosition(position);
      if (config.snapToSteps && state.step > 0)
        newValue = roundToStep(newValue);
      newValue = clamp(newValue, state.min, state.max);

      if (config.range && state.secondValue !== null) {
        // For range slider, move the closest handle
        const distToFirst = Math.abs(newValue - state.value);
        const distToSecond = Math.abs(newValue - state.secondValue);

        isSecondHandle = distToSecond < distToFirst;
        isSecondHandle
          ? (state.secondValue = newValue)
          : (state.value = newValue);
      } else {
        // Regular slider - direct update
        state.value = newValue;
      }

      // Keep a newly revealed indicator and its handle at the destination.
      render(showActiveBubble(bubbleFor(isSecondHandle)));
      emitEvent(SLIDER_EVENTS.INPUT, e);
    } catch (error) {
      console.warn("Error handling track click:", error);
    }

    // Set active elements
    state.activeHandle = isSecondHandle ? "second" : "first";
    state.activeBubble = bubbleFor(isSecondHandle);

    // Store the initial position
    initialX = pointerOf(e);

    // For centered sliders, delay starting drag to allow animation
    if (config.centered && !config.range) {
      // Add event listeners but don't start dragging yet
      followPointer();

      // A press that starts an interaction shows the pressed handle: the
      // handle narrows until the release, as it does when pressed directly.
      state.pressed = true;
      render();

      emitEvent(SLIDER_EVENTS.START, e);
    } else {
      // For non-centered sliders the drag starts here; the press shows the
      // pressed handle until the release, track press or not.
      state.dragging = false;
      state.pressed = true;
      hasActualDragStarted = false;

      // Add event listeners
      followPointer();

      render();
      emitEvent(SLIDER_EVENTS.START, e);
    }
  };

  /**
   * Handle mouse/touch move during drag
   */
  const handleMouseMove = (e: SliderPointerEvent) => {
    if (!state.pressed || !state.activeHandle || !container) return;
    e.preventDefault();

    try {
      // Get current position
      const currentX = pointerOf(e);

      // Determine if we've started a real drag
      if (
        !hasActualDragStarted &&
        Math.abs(currentX - initialX) >= DRAG_THRESHOLD
      ) {
        hasActualDragStarted = true;
        state.dragging = true;
        component.element.classList.add(
          `${component.getClass("slider")}--dragging`,
        );
      }

      // Calculate new value and apply constraints
      let newValue = getValueFromPosition(currentX);
      if (config.snapToSteps && state.step > 0)
        newValue = roundToStep(newValue);
      newValue = clamp(newValue, state.min, state.max);

      // A range handle stops at the other one rather than crossing it (Compose's
      // RangeSlider coerces each value to the other). The handles used to swap
      // roles mid-drag.
      const isSecondHandle = state.activeHandle === "second";

      if (config.range && state.secondValue !== null) {
        const [low, high] = rangeBounds(isSecondHandle);
        const clamped = Math.min(high, Math.max(low, newValue));
        if (isSecondHandle) state.secondValue = clamped;
        else state.value = clamped;
      } else {
        state.value = newValue;
      }

      render();
      emitEvent(SLIDER_EVENTS.INPUT, e);
    } catch (error) {
      console.warn("Error during slider drag:", error);
    }
  };

  const resetPress = () => {
    state.dragging = false;
    state.pressed = false;
    hasActualDragStarted = false;
    component.element.classList.remove(
      `${component.getClass("slider")}--dragging`,
    );
  };

  /**
   * Handle mouse/touch up after drag
   */
  const handleMouseUp = (e: SliderPointerEvent) => {
    if (!state.activeHandle) return;
    e.preventDefault();
    resetPress();

    // Hide bubble with delay
    hideActiveBubble(state.activeBubble, 1000);

    // Remove global event listeners
    stopFollowing();

    // Reset active handle and update UI
    state.activeHandle = null;
    render();

    // Trigger events
    emitEvent(SLIDER_EVENTS.CHANGE, e);
    emitEvent(SLIDER_EVENTS.END, e);
  };

  /**
   * Handle keyboard input
   */
  const handleKeyDown = (e: KeyboardEvent, isSecondHandle = false) => {
    if (disabled()) return;

    const step = state.step || 1;
    let newValue = isSecondHandle ? state.secondValue : state.value;
    // `range: true` with no `secondValue` gives a second handle and a null
    // second value. There is nothing to move, and arithmetic on null would
    // have produced a value out of nowhere.
    if (newValue === null) return;
    const stepSize = e.shiftKey ? step * 10 : step;

    // Handle tab key separately
    if (e.key === "Tab") return;

    // Along the track the arrows follow it as drawn (reversed in RTL, and on a
    // top-to-bottom vertical slider); across it they keep ARIA's meaning. PageUp and
    // PageDown move a tenth of the steps, one to ten of them (Compose's
    // `(steps + 1) / 10`, coerced to 1..10), raising on a horizontal slider and
    // following the track on a vertical one.
    const axis = getAxis(config, isRtl(component.element));
    const sign = arrowSign(axis);
    const intervals = Math.max(1, Math.floor((state.max - state.min) / step));
    const page = Math.min(10, Math.max(1, Math.floor(intervals / 10))) * step;
    const along = axis.vertical ? ["ArrowUp", "ArrowDown"] : ["ArrowRight", "ArrowLeft"];
    let target: number;
    if (e.key === along[0]) target = newValue + sign * stepSize;
    else if (e.key === along[1]) target = newValue - sign * stepSize;
    else if (e.key === "ArrowUp" || e.key === "ArrowRight") target = newValue + stepSize;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") target = newValue - stepSize;
    else if (e.key === "PageUp") target = newValue + (axis.vertical ? sign : 1) * page;
    else if (e.key === "PageDown") target = newValue - (axis.vertical ? sign : 1) * page;
    else if (e.key === "Home") target = state.min;
    else if (e.key === "End") target = state.max;
    else return; // Exit if not a handled key
    e.preventDefault();
    // A range handle stops at the other one, as Compose's RangeSlider coerces it.
    const [low, high] = rangeBounds(isSecondHandle);
    newValue = Math.min(high, Math.max(low, target));


    // Update active bubble reference
    state.activeBubble = bubbleFor(isSecondHandle);

    // Show value bubble during keyboard interaction
    const entering = showActiveBubble(state.activeBubble);

    // Update the value
    if (isSecondHandle) {
      state.secondValue = newValue;
    } else {
      state.value = newValue;
    }

    // Update UI and trigger events
    render(entering);
    emitEvent(SLIDER_EVENTS.INPUT, e);
    emitEvent(SLIDER_EVENTS.CHANGE, e);
  };

  /**
   * Handle focus events
   */
  const handleFocus = (e: FocusEvent, isSecondHandle = false) => {
    if (disabled()) return;

    // Track the currently focused handle
    const currentHandle = handleFor(isSecondHandle);

    // Hide previous bubble if switching between handles
    if (lastFocusedHandle && lastFocusedHandle !== currentHandle) {
      hideAllBubbles();
    }

    if (!currentHandle) return;
    lastFocusedHandle = currentHandle;

    // Add focus class and show bubble
    currentHandle.classList.add(
      `${component.getClass("slider__handle")}--focused`,
    );
    state.activeBubble = bubbleFor(isSecondHandle);
    // A focused handle narrows to 2dp and the track's gap follows it.
    render(showActiveBubble(state.activeBubble));

    emitEvent(SLIDER_EVENTS.FOCUS, e);
  };

  /**
   * Handle blur events
   */
  const handleBlur = (e: FocusEvent, isSecondHandle = false) => {
    const handleElement = handleFor(isSecondHandle);
    if (!handleElement) return;
    handleElement.classList.remove(
      `${component.getClass("slider__handle")}--focused`,
    );
    render();

    // Only hide bubble if not tabbing to another handle
    const relatedTarget = e.relatedTarget;
    const otherHandle = handleFor(!isSecondHandle);

    if (!relatedTarget || relatedTarget !== otherHandle) {
      hideActiveBubble(bubbleFor(isSecondHandle), 200);
    }

    emitEvent(SLIDER_EVENTS.BLUR, e);
  };

  /**
   * Set up all event listeners
   */
  // Each handle's listeners, made once and kept, so cleanup removes the very
  // functions setup added. Both used to be written inline, and removeEventListener
  // matches by reference, so no handle listener was ever removed: after destroy a
  // key still moved the value and focus still showed the bubble.
  const listenersFor = (isSecondHandle: boolean) => ({
    press: (e: SliderPointerEvent) => handleHandleMouseDown(e, isSecondHandle),
    keydown: (e: KeyboardEvent) => handleKeyDown(e, isSecondHandle),
    focus: (e: FocusEvent) => handleFocus(e, isSecondHandle),
    blur: (e: FocusEvent) => handleBlur(e, isSecondHandle),
  });
  const handleListeners = listenersFor(false);
  const secondHandleListeners = listenersFor(true);
  const attach = (element: HTMLElement, listeners: ReturnType<typeof listenersFor>) => {
    element.addEventListener("mousedown", listeners.press);
    element.addEventListener("touchstart", listeners.press, { passive: true });
    element.addEventListener("keydown", listeners.keydown);
    element.addEventListener("focus", listeners.focus);
    element.addEventListener("blur", listeners.blur);
  };
  const detach = (element: HTMLElement, listeners: ReturnType<typeof listenersFor>) => {
    element.removeEventListener("mousedown", listeners.press);
    element.removeEventListener("touchstart", listeners.press);
    element.removeEventListener("keydown", listeners.keydown);
    element.removeEventListener("focus", listeners.focus);
    element.removeEventListener("blur", listeners.blur);
  };

  const setupEventListeners = () => {
    if (!handle || !container) {
      console.warn(
        "Cannot set up event listeners: missing container or handle",
      );
      return;
    }

    // Use container for track events instead of track for better UX
    container.addEventListener("mousedown", handleTrackMouseDown);
    container.addEventListener("touchstart", handleTrackMouseDown, {
      passive: true,
    });

    attach(handle, handleListeners);
    if (config.range && secondHandle) attach(secondHandle, secondHandleListeners);
  };

  const cleanupEventListeners = () => {
    // Clean up container listeners
    if (container) {
      container.removeEventListener("mousedown", handleTrackMouseDown);
      container.removeEventListener("touchstart", handleTrackMouseDown);
    }

    if (handle) detach(handle, handleListeners);
    if (config.range && secondHandle) detach(secondHandle, secondHandleListeners);

    // Clean up document listeners
    stopFollowing();
  };

  // Initialize slider controller
  const initController = () => {
    try {
      // Verify we have the necessary components
      if (!handle) {
        console.warn(
          "Cannot initialize slider controller: missing required handle component",
        );
        return;
      }

      // Set handle attributes
      handle.setAttribute("aria-valuemin", String(state.min));
      handle.setAttribute("aria-valuemax", String(state.max));
      handle.setAttribute("aria-valuenow", String(state.value));

      if (config.range && secondHandle && state.secondValue !== null) {
        secondHandle.setAttribute("aria-valuemin", String(state.min));
        secondHandle.setAttribute("aria-valuemax", String(state.max));
        secondHandle.setAttribute("aria-valuenow", String(state.secondValue));
      }

      // Setup event listeners
      setupEventListeners();

      // Initial UI update
      render();
    } catch (error) {
      console.error("Error initializing slider controller:", error);
    }
  };

  // Listeners, ARIA and the first render are synchronous: keys and the pointer
  // work as soon as the slider exists, and a pointer reads the track's box at
  // event time. They used to wait a task, so an element recreating the slider
  // (a form reset, toggling range) ignored input until then. #236.
  initController();

  // What needs the slider placed is redone once it is: the direction comes from
  // an ancestor's dir, and the track measures its length (withTracks observes it
  // too). The observer reports a box when it is first laid out, then on resizes.
  const layout = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => updateHandlePositions()) : null;
  layout?.observe(component.element);

  // Register with lifecycle if available
  if (component.lifecycle) {
    const originalDestroy = component.lifecycle.destroy || (() => {});
    component.lifecycle.destroy = () => {
      layout?.disconnect();
      if (settleTimer !== null) clearTimeout(settleTimer);
      if (state.valueHideTimer !== null) clearTimeout(state.valueHideTimer);
      cleanupEventListeners();
      originalDestroy.call(component.lifecycle);
    };
  }

  //=============================================================================
  // THE PUBLIC API
  //=============================================================================

  // Each method returns the object it was called on, so calls chain. The same
  // function objects sit on the component and on the legacy `slider` object
  // below: one door, not three.
  const api: SliderComponent = {
    element: component.element,

    /**
     * Sets slider value
     * @param value New value
     * @param triggerEvent Emits `change` when true; silent by default, as a native input
     * @returns Slider component for chaining
     */
    setValue(value: number, triggerEvent = false) {
      // A range slider's first value stops at its second, as Compose's
      // RangeSliderState coerces activeRangeStart.
      const ceiling = config.range && state.secondValue !== null ? state.secondValue : state.max;
      // Snapped to the step, as keys and the pointer are and as Compose's
      // SliderState snaps a value it is given (shouldAutoSnap).
      const newValue = clamp(roundToStep(clamp(value, state.min, state.max)), state.min, ceiling);

      state.value = newValue;
      render();

      if (triggerEvent) {
        emitEvent(SLIDER_EVENTS.CHANGE);
      }

      return this;
    },

    getValue() {
      return state.value;
    },

    /**
     * Sets secondary slider value (for range slider)
     * @param value New secondary value
     * @param triggerEvent Emits `change` when true; silent by default, as a native input
     * @returns Slider component for chaining
     */
    setSecondValue(value: number, triggerEvent = false) {
      if (!config.range) return this;

      // ...and the second at the first (activeRangeEnd).
      const newValue = clamp(roundToStep(clamp(value, state.min, state.max)), state.value, state.max);
      state.secondValue = newValue;
      render();

      if (triggerEvent) {
        emitEvent(SLIDER_EVENTS.CHANGE);
      }

      return this;
    },

    getSecondValue() {
      return config.range ? state.secondValue : null;
    },

    /**
     * Sets slider minimum value
     * @param min New minimum value
     * @returns Slider component for chaining
     */
    setMin(min: number) {
      state.min = min;

      // Update ARIA attributes on handles
      if (handle) {
        handle.setAttribute("aria-valuemin", String(min));
      }

      if (config.range && secondHandle) {
        secondHandle.setAttribute("aria-valuemin", String(min));
      }

      // Clamp values to new min
      if (state.value < min) state.value = min;
      if (
        config.range &&
        state.secondValue !== null &&
        state.secondValue < min
      ) {
        state.secondValue = min;
      }

      render();
      return this;
    },

    getMin() {
      return state.min;
    },

    /**
     * Sets slider maximum value
     * @param max New maximum value
     * @returns Slider component for chaining
     */
    setMax(max: number) {
      state.max = max;

      // Update ARIA attributes on handles
      if (handle) {
        handle.setAttribute("aria-valuemax", String(max));
      }

      if (config.range && secondHandle) {
        secondHandle.setAttribute("aria-valuemax", String(max));
      }

      // Clamp values to new max
      if (state.value > max) state.value = max;
      if (
        config.range &&
        state.secondValue !== null &&
        state.secondValue > max
      ) {
        state.secondValue = max;
      }

      render();
      return this;
    },

    getMax() {
      return state.max;
    },

    /**
     * Sets slider step size
     * @param step New step size
     * @returns Slider component for chaining
     */
    setStep(step: number) {
      state.step = step;
      render();

      // Add or remove discrete class
      component.element.classList[step > 0 ? "add" : "remove"](
        `${component.getClass("slider")}--discrete`,
      );

      return this;
    },

    getStep() {
      return state.step;
    },

    enable() {
      component.disabled?.enable();
      return this;
    },

    disable() {
      component.disabled?.disable();
      // Stop movement now, but keep the pending release for change and end.
      resetPress();
      clearKeyboardFocus();
      hideAllBubbles();
      state.activeBubble = null;
      render();
      return this;
    },

    isDisabled() {
      return component.disabled?.isDisabled() ?? false;
    },

    setColor(color: SliderColor) {
      component.appearance.setColor(color);
      return this;
    },

    getColor() {
      return component.appearance.getColor();
    },

    setSize(size: SliderSize) {
      component.setSize?.(size);
      return this;
    },

    getSize() {
      return component.getSize?.() ?? "XS";
    },

    showTicks(show: boolean) {
      component.appearance.showTicks(show);
      return this;
    },

    showCurrentValue(show: boolean) {
      component.appearance.showCurrentValue(show);
      return this;
    },

    setLabel(text: string) {
      component.label?.setText(text);
      return this;
    },

    getLabel() {
      return component.label?.getText() ?? "";
    },

    setInsetIcon(icon: string, atMin?: string) {
      component.setInsetIcon?.(icon, atMin);
      return this;
    },

    setIcon(iconHtml: string) {
      component.icon?.setIcon(iconHtml);
      return this;
    },

    getIcon() {
      return component.icon?.getIcon() ?? "";
    },

    on<K extends keyof SliderEvents>(event: K, handler: SliderEvents[K]) {
      component.on?.(event, handler as EventCallback);
      return this;
    },

    off<K extends keyof SliderEvents>(event: K, handler: SliderEvents[K]) {
      component.off?.(event, handler as EventCallback);
      return this;
    },

    destroy() {
      component.lifecycle?.destroy?.();
    },
  };

  // The older door onto the same functions, plus the two names only it had.
  // The public component never carried either.
  const slider = {
    setValue: api.setValue,
    getValue: api.getValue,
    setSecondValue: api.setSecondValue,
    getSecondValue: api.getSecondValue,
    setMin: api.setMin,
    getMin: api.getMin,
    setMax: api.setMax,
    getMax: api.getMax,
    setStep: api.setStep,
    getStep: api.getStep,
    regenerateTicks() {
      render(); // Track will redraw ticks based on current state
      return this;
    },
    updateUi() {
      render();
      return this;
    },
  };

  // Return enhanced component
  return {
    ...component,
    ...api,
    // Provide controller API under 'slider' property for backward compatibility
    slider,
  };
};
