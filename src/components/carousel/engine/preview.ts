// src/components/carousel/engine/preview.ts
//
// The opening paint, and the size the server uses when the host has no layout.
// Both are installed on the SSR bridge. A browser bundle does not import this
// module; the engine asks the bridge and finds nothing.

import { CAROUSEL_VARIANTS } from "../constants";
import { isServerMount } from "../../../elements/lifecycle";
import { PREVIEW_STYLE, type SlideRecord } from "./slides";
import type { Layout, Placement } from "./geometry";

const transformOf = (start: number, sign: number, vertical: boolean): string =>
  vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset: number, vertical: boolean): string => vertical ? `${inset}px 0` : `0 ${inset}px`;
const clipOf = (inset: number, vertical: boolean, corner: string): string =>
  inset > 0 ? `inset(${insetOf(inset, vertical)} round ${corner})` : "";

const previewItem = (index: number): string => `[part="layer"] > [part="item"][data-index="${index}"]`;
const rtlPlacement = (selector: string, start: number): string =>
  `${selector}:dir(rtl){left:auto!important;right:0!important;transform:${transformOf(start, -1, false)}!important}`;

const roundCss = (value: number): string => {
  const fixed = Math.abs(value) < 1e-4 ? 0 : Math.round(value * 1000) / 1000;
  return String(fixed);
};

const linearCss = (w0: number, v0: number, w1: number, v1: number, negate = false): string => {
  const s = negate ? -1 : 1;
  const a = v0 * s;
  const b = v1 * s;
  const slope = (b - a) / (w1 - w0);
  if (Math.abs(slope) < 1e-4) return `${roundCss(a)}px`;
  const intercept = a - slope * w0;
  // The engine reads clientWidth, an integer. round() evaluates the slope at
  // that integer when the container width is fractional. At an integer width
  // it is the same value as the plain cqi term.
  const coeff = roundCss(slope * 100);
  const rounded = `${coeff} * round(100cqi, 1px) / 100`;
  if (Math.abs(intercept) < 1e-3) return `calc(${rounded})`;
  return `calc(${rounded} ${intercept >= 0 ? "+" : "-"} ${roundCss(Math.abs(intercept))}px)`;
};

interface FluidSlideSample {
  index: number;
  start: number;
  inset: number;
  fade: number;
  visible: boolean;
}

interface FluidSample {
  size: number;
  itemSize: number;
  slides: FluidSlideSample[];
}

const FLUID_MIN = 240;
const FLUID_MAX = 1440;
const FLUID_TOLERANCE = 0.25;
const FLUID_FADE_TOLERANCE = 0.02;

const buildFluidRules = (
  makeLayout: (size: number, reduced: boolean) => Layout | null,
  mountedIndices: readonly number[],
  count: number,
  index: number,
  prefix: string,
  reduced: boolean,
): string[] => {
  const sampleAt = (size: number): FluidSample | null => {
    const layout = makeLayout(size, reduced);
    if (!layout) return null;
    const position = layout.stops.of(index, 0);
    const [first, last] = layout.range(position);
    const place = layout.place(position);
    const placement: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
    const slides: FluidSlideSample[] = [];
    for (const slideIndex of mountedIndices) {
      const occurrence = layout.stops.bounds ? slideIndex
        : slideIndex + count * Math.round(((first + last) / 2 - slideIndex) / count);
      place(occurrence, placement);
      const visible = occurrence >= first && occurrence <= last && !placement.offscreen;
      slides.push({
        index: slideIndex,
        start: placement.start,
        inset: placement.inset,
        fade: placement.fade,
        visible,
      });
    }
    return { size, itemSize: layout.itemSize, slides };
  };

  const isLinear = (a: FluidSample, m: FluidSample, b: FluidSample): boolean => {
    const t = (m.size - a.size) / (b.size - a.size);
    const lerp = (x: number, y: number): number => x + (y - x) * t;
    if (Math.abs(m.itemSize - lerp(a.itemSize, b.itemSize)) > FLUID_TOLERANCE) return false;
    for (let i = 0; i < a.slides.length; i++) {
      const sa = a.slides[i]!;
      const sm = m.slides[i]!;
      const sb = b.slides[i]!;
      if (sa.visible !== sm.visible || sm.visible !== sb.visible) return false;
      if (!sm.visible) continue;
      if (Math.abs(sm.start - lerp(sa.start, sb.start)) > FLUID_TOLERANCE) return false;
      if (Math.abs(sm.inset - lerp(sa.inset, sb.inset)) > FLUID_TOLERANCE) return false;
      const midFade = (sa.fade + sb.fade) / 2;
      if (Math.abs(sb.fade - sa.fade) > FLUID_FADE_TOLERANCE || Math.abs(sm.fade - midFade) > FLUID_FADE_TOLERANCE / 2) return false;
    }
    return true;
  };

  // The live layout reads the scroller's integer clientWidth. Sample those
  // widths and keep a segment only while every integer in it stays on the
  // line between its ends, with one fade and one visible set. A jump starts
  // the next segment, so it never falls inside one.
  const samples: FluidSample[] = [];
  for (let size = FLUID_MIN; size <= FLUID_MAX; size += 1) {
    const sample = sampleAt(size);
    if (!sample) return [];
    samples.push(sample);
  }
  const edgesAgree = (a: FluidSample, b: FluidSample): boolean => {
    for (let i = 0; i < a.slides.length; i++) {
      const sa = a.slides[i]!;
      const sb = b.slides[i]!;
      if (sa.visible !== sb.visible) return false;
      if (sa.visible && Math.abs(sa.fade - sb.fade) > FLUID_FADE_TOLERANCE) return false;
    }
    return true;
  };
  const holds = (from: number, to: number): boolean => {
    const a = samples[from]!;
    const b = samples[to]!;
    if (!edgesAgree(a, b)) return false;
    for (let i = from + 1; i < to; i++) {
      if (!isLinear(a, samples[i]!, b)) return false;
    }
    return true;
  };
  // A one-pixel segment paints only its start. Pin the far end to those same
  // values so the fade and the visible set stay this integer's when the next
  // integer jumps. The query is `width >= n` and `width < n + 1`.
  const pin = (sample: FluidSample): [FluidSample, FluidSample] => [
    sample,
    { size: sample.size + 1, itemSize: sample.itemSize, slides: sample.slides },
  ];
  const segments: Array<[FluidSample, FluidSample]> = [];
  let from = 0;
  while (from < samples.length) {
    if (from === samples.length - 1) {
      segments.push(pin(samples[from]!));
      break;
    }
    let to = from + 1;
    if (!holds(from, to)) {
      segments.push(pin(samples[from]!));
      from = to;
      continue;
    }
    while (to + 1 < samples.length && holds(from, to + 1)) to += 1;
    segments.push([samples[from]!, samples[to]!]);
    if (to === samples.length - 1) break;
    from = to;
  }

  const out: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i]!;
    const query = segments.length === 1
      ? ""
      : i === 0
        ? `@container (width < ${roundCss(b.size)}px){`
        : i === segments.length - 1
          ? `@container (width >= ${roundCss(a.size)}px){`
          : `@container (width >= ${roundCss(a.size)}px) and (width < ${roundCss(b.size)}px){`;
    const body: string[] = [
      `[part="layer"]>[part="item"]{width:${linearCss(a.size, a.itemSize, b.size, b.itemSize)}!important}`,
    ];
    for (let s = 0; s < a.slides.length; s++) {
      const sa = a.slides[s]!;
      const sb = b.slides[s]!;
      const selector = previewItem(sa.index);
      if (!sa.visible && !sb.visible) {
        body.push(`${selector}{visibility:hidden!important}`);
        continue;
      }
      const startLtr = linearCss(a.size, sa.start, b.size, sb.start);
      const startRtl = linearCss(a.size, sa.start, b.size, sb.start, true);
      const hasInset = sa.inset > 0 || sb.inset > 0;
      const insetExpr = hasInset ? linearCss(a.size, sa.inset, b.size, sb.inset) : "0px";
      const clip = hasInset ? `inset(0 ${insetExpr} round var(--${prefix}-carousel-corner))` : "none";
      body.push(
        `${selector}{visibility:visible!important;transform:translate3d(${startLtr},0,0)!important;`
        + `clip-path:${clip}!important;--${prefix}-carousel-inset:0 ${insetExpr}!important;`
        + `--${prefix}-carousel-fade:${((sa.fade + sb.fade) / 2).toFixed(3)}!important}`,
      );
      body.push(`${selector}:dir(rtl){left:auto!important;right:0!important;transform:translate3d(${startRtl},0,0)!important}`);
    }
    out.push(query ? `${query}${body.join("")}}` : body.join(""));
  }
  return out;
};

/** The browser resolves the authored direction, motion preference and fluid width on first paint. */
export const openingPreview = (
  alternate: Layout | null,
  records: SlideRecord[],
  index: number,
  vertical: boolean,
  configuredPrefix: string | undefined,
  fluidLayout?: (size: number, reduced: boolean) => Layout | null,
): HTMLStyleElement | null => {
  const prefix = configuredPrefix && /^[\w-]+$/.test(configuredPrefix) ? configuredPrefix : "mtrl";
  const rules: string[] = [];
  if (fluidLayout) {
    const mountedIndices = records.filter((record) => record.element?.parentNode).map((record) => record.index);
    if (mountedIndices.length) {
      // The scroller is the measured box. WebKit's container queries truncate a
      // fractional width, so a query edge at n − 0.5 still selects n there while
      // clientWidth has already rounded to n + 1. The layer becomes the query
      // container and its width is that same rounded pixel, which both engines
      // then match with the integer segment.
      rules.push(`[part="scroller"]{container-type:inline-size}`);
      rules.push(`[part="layer"]{container-type:inline-size;width:round(100cqi, 1px)!important}`);
      rules.push(...buildFluidRules(fluidLayout, mountedIndices, records.length, index, prefix, false));
      rules.push("@media (prefers-reduced-motion: reduce){");
      rules.push(...buildFluidRules(fluidLayout, mountedIndices, records.length, index, prefix, true));
      rules.push("}");
    }
  } else {
    if (!vertical) {
      for (const record of records) {
        const start = record.told?.[0];
        if (record.element?.parentNode && start !== undefined && Number.isFinite(start)) {
          rules.push(rtlPlacement(previewItem(record.index), start));
        }
      }
    }
    if (alternate) {
      const position = alternate.stops.of(index, 0);
      const [first, last] = alternate.range(position);
      const place = alternate.place(position);
      const placement: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      rules.push("@media (prefers-reduced-motion: reduce){");
      for (const record of records) {
        if (!record.element?.parentNode) continue;
        const occurrence = alternate.stops.bounds ? record.index
          : record.index + records.length * Math.round(((first + last) / 2 - record.index) / records.length);
        place(occurrence, placement);
        const { start, inset, fade, offscreen } = placement;
        const visible = occurrence >= first && occurrence <= last && !offscreen;
        const selector = previewItem(record.index);
        rules.push(`${selector}{`
          + `${vertical ? "height" : "width"}:${alternate.itemSize}px!important;`
          + `visibility:${visible ? "visible" : "hidden"}!important;`
          + `transform:${transformOf(start, 1, vertical)}!important;`
          + `clip-path:${clipOf(inset, vertical, `var(--${prefix}-carousel-corner)`) || "none"}!important;`
          + `--${prefix}-carousel-inset:${insetOf(inset, vertical)}!important;`
          + `--${prefix}-carousel-fade:${fade.toFixed(3)}!important}`);
        if (!vertical) rules.push(rtlPlacement(selector, start));
      }
      rules.push("}");
    }
  }
  if (!rules.length) return null;
  const style = document.createElement("style");
  style.setAttribute(PREVIEW_STYLE, "");
  style.textContent = rules.join("");
  return style;
};

/**
 * The opening size while the element is mounting on the server. The server
 * realm has no layout. An authored pixel dimension gives an opening size; a
 * fluid host emits container-query rules resolved by the browser.
 */
export const serverCarouselSize = (host: HTMLElement): { size: number; fluid?: boolean } | undefined => {
  if (!isServerMount(host)) return undefined;
  const vertical = host.getAttribute("variant") === CAROUSEL_VARIANTS.FULL_SCREEN;
  const dimension = vertical ? host.style.height : host.style.width;
  const pixels = dimension?.match(/^(\d+(?:\.\d+)?)px$/)?.[1];
  const size = pixels ? Math.max(1, Math.round(Number(pixels))) : vertical ? innerHeight : innerWidth;
  return { size, ...(pixels ? {} : { fluid: true }) };
};
