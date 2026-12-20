// src/components/carousel/engine/preview.ts
//
// The opening paint, and the size the server uses when the host has no layout.
// Both are installed on the SSR bridge. A browser bundle does not import this
// module; the engine asks the bridge and finds nothing.

import { CAROUSEL_DEFAULTS, CAROUSEL_VARIANTS } from "../constants";
import { heroArrangement, multiBrowseArrangement, type KeylineRules } from "../keylines";
import type { Arrangement } from "../arrangement";
import type { CarouselVariant } from "../types";
import { isServerMount } from "../../../elements/lifecycle";
import { PREVIEW_STYLE, type SlideRecord } from "./slides";
import type { Layout, Placement } from "./geometry";
import { PREFIX } from "../../../core/config";

export interface CarouselPreviewLayout {
  variant: CarouselVariant;
  gap: number;
  padding: number;
  itemWidth?: number;
  minSmallItemWidth?: number;
  maxSmallItemWidth?: number;
}

// Each contained carousel without an authored width has its first paint laid
// out by container queries on its host: one rule per range of widths where the
// engine's arrangement has the same large, medium and small counts. The sizes
// are the engine's own fit formula in calc(), min() and clamp(), and each slide
// takes its slot's width at the start of the slot before it. The reduced-motion
// alternate below stays last so it still wins inside its media query.
const PREVIEW_MAX_WIDTH = 4096;
const previewNumber = (value: number): string => {
  if (value === 0) return "0";
  const text = value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  return text === "-0" ? "0" : text;
};
const previewRules = (layout: CarouselPreviewLayout): KeylineRules => ({
  minSmallSize: layout.minSmallItemWidth ?? CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH,
  maxSmallSize: layout.maxSmallItemWidth ?? CAROUSEL_DEFAULTS.MAX_SMALL_ITEM_WIDTH,
  anchorSize: CAROUSEL_DEFAULTS.ANCHOR_SIZE,
  mediumLargeThreshold: CAROUSEL_DEFAULTS.MEDIUM_LARGE_THRESHOLD,
});
interface PreviewArrangementRange {
  start: number;
  arrangement: Arrangement;
}
const previewRangeCache = new Map<string, PreviewArrangementRange[]>();
const previewArrangementRanges = (
  layout: CarouselPreviewLayout,
  count: number,
  rules: KeylineRules,
): PreviewArrangementRange[] => {
  const key = JSON.stringify([layout.variant, layout.gap, layout.padding, layout.itemWidth ?? null,
    rules.minSmallSize, rules.maxSmallSize, count]);
  const cached = previewRangeCache.get(key);
  if (cached) return cached;
  const startHost = Math.ceil(layout.padding * 2 + rules.minSmallSize * 3 + layout.gap * 2 + 1);
  const ranges: PreviewArrangementRange[] = [];
  if (startHost <= PREVIEW_MAX_WIDTH) {
    const arrangementAt = (size: number): Arrangement | null => {
      if (layout.variant === CAROUSEL_VARIANTS.MULTI_BROWSE) {
        return multiBrowseArrangement(size, layout.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH, layout.gap, count, rules);
      }
      const hero = heroArrangement(size, layout.itemWidth ?? null, layout.gap, count,
        layout.variant === CAROUSEL_VARIANTS.HERO_CENTER, rules);
      return hero?.arrangement ?? null;
    };
    let signature = "";
    for (let host = startHost; host <= PREVIEW_MAX_WIDTH; host++) {
      const arrangement = arrangementAt(host - layout.padding * 2);
      if (!arrangement) continue;
      const next = `${arrangement.largeCount},${arrangement.mediumCount},${arrangement.smallCount}`;
      if (next !== signature) {
        ranges.push({ start: host, arrangement });
        signature = next;
      }
    }
  }
  if (previewRangeCache.size >= 128) previewRangeCache.clear();
  previewRangeCache.set(key, ranges);
  return ranges;
};
const fluidPreview = (
  layout: CarouselPreviewLayout,
  count: number,
  mounted: number,
  prefix: string,
): string => {
  if (count <= 0 || mounted <= 0) return "";
  const rules = previewRules(layout);
  const ranges = previewArrangementRanges(layout, count, rules);
  if (!ranges.length) return "";
  const { gap, padding } = layout;
  const minSmall = rules.minSmallSize;
  const maxSmall = rules.maxSmallSize;
  const visibleState = new Array<boolean>(mounted).fill(true);
  const mark = (name: string, value: string): string => `--mcq-${name}:${value}`;
  let css = ":host{container-type:inline-size}";
  let first = true;
  for (const { start, arrangement } of ranges) {
    const { largeCount: L, mediumCount: M, smallCount: S } = arrangement;
    const decl: string[] = [];
    if (first) {
      const preferred = layout.variant === CAROUSEL_VARIANTS.MULTI_BROWSE
        ? (layout.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH)
        : layout.itemWidth;
      decl.push(mark("z", `calc(100cqi - ${previewNumber(padding * 2)}px)`));
      decl.push(mark("t", preferred === undefined ? "var(--mcq-z)" : `min(${previewNumber(preferred)}px,var(--mcq-z))`));
      decl.push(mark("b", `clamp(${previewNumber(minSmall)}px,calc(var(--mcq-t)*0.333333),${previewNumber(maxSmall)}px)`));
      decl.push(mark("c", "calc((var(--mcq-t) + var(--mcq-b))*0.5)"));
      decl.push(mark("x0", "0px"));
      for (let i = 1; i < mounted; i++) {
        decl.push(mark(`x${i}`, `calc(var(--mcq-x${i - 1}) + var(--mcq-w${i - 1}) + ${previewNumber(gap)}px)`));
      }
    }
    const gapTotal = (L + M + S - 1) * gap;
    decl.push(mark("p", gapTotal === 0 ? "var(--mcq-z)" : `calc(var(--mcq-z) - ${previewNumber(gapTotal)}px)`));
    const taken: string[] = [L === 1 ? "var(--mcq-t)" : `var(--mcq-t)*${previewNumber(L)}`];
    if (M > 0) taken.push(M === 1 ? "var(--mcq-c)" : `var(--mcq-c)*${previewNumber(M)}`);
    if (S > 0) taken.push(S === 1 ? "var(--mcq-b)" : `var(--mcq-b)*${previewNumber(S)}`);
    decl.push(mark("d", `calc(var(--mcq-p) - ${taken.join(" - ")})`));
    if (S > 0) {
      decl.push(mark("s", `clamp(${previewNumber(minSmall)}px,calc(var(--mcq-b) + var(--mcq-d)*${previewNumber(1 / S)}),${previewNumber(maxSmall)}px)`));
    }
    const largeScale = 1 / (L + M / 2);
    const smallWeight = S + M / 2;
    const largeBase = (): string => {
      if (M === 0) {
        if (S === 0) return L === 1 ? "var(--mcq-p)" : `calc(var(--mcq-p)*${previewNumber(largeScale)})`;
        const smallTerm = smallWeight === 1 ? " - var(--mcq-s)" : ` - var(--mcq-s)*${previewNumber(smallWeight)}`;
        return L === 1
          ? `calc(var(--mcq-p)${smallTerm})`
          : `calc((var(--mcq-p)${smallTerm})*${previewNumber(largeScale)})`;
      }
      if (S === 0) return `calc(var(--mcq-p)*${previewNumber(largeScale)})`;
      return `calc((var(--mcq-p) - var(--mcq-s)*${previewNumber(smallWeight)})*${previewNumber(largeScale)})`;
    };
    if (M > 0) {
      decl.push(mark("k", largeBase()));
      decl.push(mark("q", S > 0 ? "calc((var(--mcq-k) + var(--mcq-s))*0.5)" : "calc(var(--mcq-k)*0.5)"));
      decl.push(mark("a", `calc((var(--mcq-t) - var(--mcq-k))${L === 1 ? "" : `*${previewNumber(L)}`})`));
      decl.push(mark("f", `calc(var(--mcq-q)*${previewNumber(0.1 * M)})`));
      decl.push(mark("g", "clamp(calc(var(--mcq-f)*-1),var(--mcq-a),var(--mcq-f))"));
      decl.push(mark("l", `calc(var(--mcq-k) + var(--mcq-g)${L === 1 ? "" : `*${previewNumber(1 / L)}`})`));
      decl.push(mark("m", `calc(var(--mcq-q) - var(--mcq-g)*${previewNumber(1 / M)})`));
    } else {
      decl.push(mark("l", largeBase()));
    }
    const visible = Math.min(L + M + S, count);
    for (let i = 0; i < Math.min(visible, mounted); i++) {
      const type = i < L ? "l" : i < L + M ? "m" : "s";
      decl.push(mark(`w${i}`, `var(--mcq-${type})`));
    }
    for (let i = 0; i < mounted; i++) {
      const on = i < visible;
      if (on !== visibleState[i]) {
        decl.push(mark(`v${i}`, on ? "visible" : "hidden"));
        visibleState[i] = on;
      }
    }
    let block = `[part=carousel]{${decl.join(";")}}`;
    if (first) {
      const item = '[part="layer"]>[part="item"]';
      block += `${item}{inset-inline:auto!important;transform:none!important;clip-path:none!important;--mtrl-carousel-inset:0 0px!important}`;
      block += `${item} [part="image"]{transform:none!important;margin-inline-start:calc(-1 * var(--${prefix}-carousel-mask-inset,0px))!important}`;
      for (let i = 0; i < mounted; i++) {
        block += `${item}[data-index="${i}"]{width:var(--mcq-w${i})!important;inset-inline-start:var(--mcq-x${i})!important;visibility:var(--mcq-v${i},visible)!important;--${prefix}-carousel-mask-inset:calc((var(--mcq-l) - var(--mcq-w${i}))*0.5)!important}`;
      }
    }
    css += `@container (width>=${start}px){${block}}`;
    first = false;
  }
  return css;
};

const transformOf = (start: number, sign: number, vertical: boolean): string =>
  vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset: number, vertical: boolean): string => vertical ? `${inset}px 0` : `0 ${inset}px`;

const previewItem = (index: number): string => `[part="layer"] > [part="item"][data-index="${index}"]`;
const inlinePlacement = (start: number): string =>
  `inset-inline:auto!important;inset-inline-start:${start}px!important;transform:none!important`;

/** The browser resolves the authored direction and motion preference on first paint. */
export const openingPreview = (
  alternate: Layout | null, records: SlideRecord[], index: number, vertical: boolean, configuredPrefix: string | undefined,
  layout?: CarouselPreviewLayout,
): HTMLStyleElement | null => {
  const rules: string[] = [];
  const prefix = configuredPrefix && /^[\w-]+$/.test(configuredPrefix) ? configuredPrefix : PREFIX;
  if (!vertical) {
    for (const record of records) {
      const start = record.told?.[0];
      const leadClip = record.told?.[4] ?? 0;
      if (record.element?.parentNode && start !== undefined && Number.isFinite(start)) {
        const clip = leadClip > 0 ? `;clip-path:inset(0 ${leadClip}px 0 0)!important` : "";
        rules.push(`${previewItem(record.index)}{${inlinePlacement(start)}${clip}}`);
        if (leadClip > 0) {
          rules.push(`${previewItem(record.index)}:dir(rtl){clip-path:inset(0 0 0 ${leadClip}px)!important}`);
        }
      }
    }
  }
  if (layout && !vertical && index === 0) {
    const mounted = records.filter((record) => record.element?.parentNode && record.told);
    if (mounted.length > 0 && mounted.every((record, i) => record.index === i)) {
      const fluid = fluidPreview(layout, records.length, mounted.length, prefix);
      if (fluid) rules.push(fluid);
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
      const { start, inset, fade, offscreen, size: span } = placement;
      const visible = occurrence >= first && occurrence <= last && !offscreen;
      const visual = start + inset;
      const painted = Math.max(0, (span ?? alternate.itemSize) - inset * 2);
      const selector = previewItem(record.index);
      rules.push(`${selector}{`
        + `${vertical ? "height" : "width"}:${painted}px!important;`
        + `visibility:${visible ? "visible" : "hidden"}!important;`
        + `${vertical ? `transform:${transformOf(visual, 1, true)}!important;` : `${inlinePlacement(visual)};`}`
        + `clip-path:none!important;`
        + `--${prefix}-carousel-inset:${insetOf(0, vertical)}!important;`
        + `--${prefix}-carousel-fade:${fade.toFixed(3)}!important;`
        // The image is laid out wider than the box and cropped by the mask;
        // keep the placement's real inset so the preview paints the same
        // image rect the upgraded element paints (0px would shrink it).
        + `--${prefix}-carousel-mask-inset:${inset}px!important}`);
      if (!vertical) {
        // Shift the image with a logical margin, not a signed physical
        // offset: :dir(rtl) cannot see `direction: rtl` inherited from a
        // stylesheet, and the detached server host cannot see the eventual
        // document's direction at all.
        rules.push(`${selector} [part="image"]{transform:none!important;`
          + `margin-inline-start:calc(-1 * var(--${prefix}-carousel-mask-inset, 0px))!important}`);
      }
    }
    rules.push("}");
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
 * fluid host uses the server viewport as an estimate.
 */
export const serverCarouselSize = (host: HTMLElement): { size: number } | undefined => {
  if (!isServerMount(host)) return undefined;
  const variant = host.getAttribute("variant");
  const vertical = variant === CAROUSEL_VARIANTS.FULL_SCREEN;
  const contained = !vertical && variant !== CAROUSEL_VARIANTS.UNCONTAINED;
  const authored = Number(host.getAttribute("padding"));
  const pad = contained ? (Number.isFinite(authored) && host.hasAttribute("padding") ? authored : CAROUSEL_DEFAULTS.PADDING) : 0;
  const dimension = vertical ? host.style.height : host.style.width;
  const pixels = dimension?.match(/^(\d+(?:\.\d+)?)px$/)?.[1];
  const outer = pixels === undefined ? (vertical ? innerHeight : innerWidth) : Number(pixels);
  return { size: Math.max(1, Math.round(outer - pad * 2)) };
};
