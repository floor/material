// src/components/carousel/engine/preview.ts
//
// The opening paint, and the size the server uses when the host has no layout.
// Both are installed on the SSR bridge. A browser bundle does not import this
// module; the engine asks the bridge and finds nothing.

import { CAROUSEL_DEFAULTS, CAROUSEL_VARIANTS } from "../constants";
import { isServerMount } from "../../../elements/lifecycle";
import { PREVIEW_STYLE, type SlideRecord } from "./slides";
import type { Layout, Placement } from "./geometry";
import { PREFIX } from "../../../core/config";

const transformOf = (start: number, sign: number, vertical: boolean): string =>
  vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset: number, vertical: boolean): string => vertical ? `${inset}px 0` : `0 ${inset}px`;

const previewItem = (index: number): string => `[part="layer"] > [part="item"][data-index="${index}"]`;
const inlinePlacement = (start: number): string =>
  `inset-inline:auto!important;inset-inline-start:${start}px!important;transform:none!important`;

/** The browser resolves the authored direction and motion preference on first paint. */
export const openingPreview = (
  alternate: Layout | null, records: SlideRecord[], index: number, vertical: boolean, configuredPrefix: string | undefined,
): HTMLStyleElement | null => {
  const rules: string[] = [];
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
  if (alternate) {
    const prefix = configuredPrefix && /^[\w-]+$/.test(configuredPrefix) ? configuredPrefix : PREFIX;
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
