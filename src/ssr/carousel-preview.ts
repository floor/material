// src/ssr/carousel-preview.ts
//
// Server-only piecewise-linear @container preview CSS for fluid carousels.
// Registered on the Symbol.for("mtrl.ssr") bridge by src/ssr/render-element.ts
// so client bundles never carry this code.

import type { Layout, Placement } from "../components/carousel/engine/geometry";

const previewItem = (index: number): string => `[part="layer"] > [part="item"][data-index="${index}"]`;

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
  const term = `${roundCss(slope * 100)}cqi`;
  if (Math.abs(intercept) < 1e-3) return term;
  return `calc(${term} ${intercept >= 0 ? "+" : "-"} ${roundCss(Math.abs(intercept))}px)`;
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
const FLUID_MIN_SPAN = 4;
const FLUID_TOLERANCE = 0.25;

const buildRulesForMotion = (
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
    }
    return true;
  };

  const raw: Array<[FluidSample, FluidSample]> = [];
  const subdivide = (a: FluidSample, b: FluidSample): void => {
    const span = b.size - a.size;
    if (span <= FLUID_MIN_SPAN) {
      raw.push([a, b]);
      return;
    }
    const m = sampleAt(a.size + span * 0.5);
    const m1 = sampleAt(a.size + span * 0.25);
    const m3 = sampleAt(a.size + span * 0.75);
    if (!m || !m1 || !m3) {
      raw.push([a, b]);
      return;
    }
    if (isLinear(a, m, b) && isLinear(a, m1, b) && isLinear(a, m3, b)) {
      raw.push([a, b]);
      return;
    }
    subdivide(a, m);
    subdivide(m, b);
  };

  const low = sampleAt(FLUID_MIN);
  const high = sampleAt(FLUID_MAX);
  if (!low || !high) return [];
  subdivide(low, high);

  // Merge adjacent colinear intervals to keep the generated stylesheet compact.
  const segments: Array<[FluidSample, FluidSample]> = [];
  for (const seg of raw) {
    const prev = segments[segments.length - 1];
    const mid = prev ? sampleAt((prev[0].size + seg[1].size) / 2) : null;
    if (prev && mid && isLinear(prev[0], prev[1], seg[1]) && isLinear(prev[0], mid, seg[1])) {
      prev[1] = seg[1];
    } else {
      segments.push([seg[0], seg[1]]);
    }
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
        + `--${prefix}-carousel-fade:${sa.fade.toFixed(3)}!important}`,
      );
      body.push(`${selector}:dir(rtl){left:auto!important;right:0!important;transform:translate3d(${startRtl},0,0)!important}`);
    }
    out.push(query ? `${query}${body.join("")}}` : body.join(""));
  }
  return out;
};

/** Builds container-query preview CSS rules for a fluid server-rendered carousel. */
export const buildCarouselFluidPreview = (
  makeLayout: (size: number, reduced: boolean) => Layout | null,
  mountedIndices: readonly number[],
  count: number,
  index: number,
  prefix: string,
): string[] => {
  if (!mountedIndices.length) return [];
  return [
    `[part="scroller"]{container-type:inline-size}`,
    ...buildRulesForMotion(makeLayout, mountedIndices, count, index, prefix, false),
    "@media (prefers-reduced-motion: reduce){",
    ...buildRulesForMotion(makeLayout, mountedIndices, count, index, prefix, true),
    "}",
  ];
};
