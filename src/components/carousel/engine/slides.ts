// src/components/carousel/engine/slides.ts
//
// The windowed renderer: every record is data, and only the slides near the
// position have an element. A slide that leaves the window takes its element
// out of the page with it, and the last ones out are kept as they are: a
// slide that comes back soon has its picture decoded and its content alive.

import type { CarouselConfig, CarouselSlide, SlidesAPI } from "../types";
import { createSlideElement } from "../features/slides";
import { getHTMLPolicy } from "../../../core/dom/html";
import type { Layout, Placement } from "./geometry";

/** Slides out of the window whose elements are kept */
const KEPT = 24;

/** A record for as long as it is in the carousel, wherever it moves. */
export interface SlideRecord {
  slide: CarouselSlide;
  index: number;
  /** Where it stands in the strip: its index, or the same modulo the number of slides without ends */
  occurrence: number;
  element: HTMLElement | null;
  /** What the element was last told: start, inset, fade, hidden */
  told: [start: number, inset: number, fade: number, hidden: number] | null;
}

export const PREVIEW_STYLE = "data-mtrl-carousel-preview";

const transformOf = (start: number, sign: number, vertical: boolean): string =>
  vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset: number, vertical: boolean): string => vertical ? `${inset}px 0` : `0 ${inset}px`;
const clipOf = (inset: number, vertical: boolean, corner: string): string =>
  inset > 0 ? `inset(${insetOf(inset, vertical)} round ${corner})` : "";

const previewItem = (index: number): string => `[part="layer"] > [part="item"][data-index="${index}"]`;
const rtlPlacement = (selector: string, start: number): string =>
  `${selector}:dir(rtl){left:auto!important;right:0!important;transform:${transformOf(start, -1, false)}!important}`;

type FluidPreviewBuilder = (
  makeLayout: (size: number, reduced: boolean) => Layout | null,
  mountedIndices: readonly number[],
  count: number,
  index: number,
  prefix: string,
) => string[];

const fluidPreviewBridge = (): FluidPreviewBuilder | undefined =>
  (globalThis as Record<symbol, { carouselFluidPreview?: FluidPreviewBuilder }>)[Symbol.for("mtrl.ssr")]?.carouselFluidPreview;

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
  const fluidBuilder = fluidLayout ? fluidPreviewBridge() : undefined;
  if (fluidLayout && fluidBuilder) {
    const mountedIndices = records.filter((record) => record.element?.parentNode).map((record) => record.index);
    rules.push(...fluidBuilder(fluidLayout, mountedIndices, records.length, index, prefix));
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

type Pins = Array<SlideRecord | null | undefined>;

interface Host {
  element: HTMLElement;
  getClass: (name: string) => string;
}

export interface SlidesOptions {
  config: CarouselConfig;
  vertical: boolean;
  corner: string;
  /** The collection has changed */
  onChange: () => void;
}

/**
 * A slide's content meets the policy at the call that gives it, as it did
 * when every slide was in the page: a refusal comes there, and a slide that
 * never comes into the page does not hide it. Nothing is created.
 */
const check = (slide: CarouselSlide): CarouselSlide => {
  const { content } = slide;
  if (typeof content === "string") {
    if (content) getHTMLPolicy()?.sanitize(content);
  } else if (content !== undefined && typeof (content as Node | null)?.nodeType !== "number") {
    throw new TypeError("A carousel slide's content is a string or a node");
  }
  return slide;
};
const toRecord = (slide: CarouselSlide): SlideRecord => ({ slide: check(slide), index: 0, occurrence: 0, element: null, told: null });

const loadingOf = ({ slide, index }: SlideRecord): "eager" | "lazy" => slide.loading ?? (index === 0 ? "eager" : "lazy");

// The element layer annotates these nodes with parts after the slide renderer runs.
const sameContent = (server: Node, client: Node): boolean => {
  if (server.nodeType !== client.nodeType || server.nodeName !== client.nodeName) return false;
  if (client.nodeType !== 1) return server.isEqualNode(client);
  const a = server as Element;
  const b = client as Element;
  const attrs = Array.from(a.attributes).filter(attr => attr.name !== "part");
  return attrs.length === b.attributes.length && attrs.every(attr => b.getAttribute(attr.name) === attr.value)
    && sameChildren(a, b);
};

const sameChildren = (a: Node, b: Node): boolean =>
  a.childNodes.length === b.childNodes.length && Array.from(a.childNodes).every((node, i) => sameContent(node, b.childNodes[i]!));

export const createSlides = (host: Host, { config, vertical, corner, onChange }: SlidesOptions, adopted?: readonly HTMLElement[]) => {
  // The wrappers are the scroller, the track and the layer. A slide's markup
  // comes from one renderer; the index, the name and the image loading are
  // written again at mount.
  const prefix = host.getClass("carousel");
  const scroller = document.createElement("div");
  scroller.className = `${prefix}__scroller`;
  const track = document.createElement("div");
  track.className = `${prefix}__track`;
  const layer = document.createElement("div");
  layer.className = `${prefix}__layer`;
  track.appendChild(layer);
  scroller.appendChild(track);
  host.element.appendChild(scroller);
  const insetProperty = `--${config.prefix}-carousel-inset`;
  const fadeProperty = `--${config.prefix}-carousel-fade`;

  let records: SlideRecord[] = [];
  /** The slides in the page, in order */
  let mounted: SlideRecord[] = [];
  let kept: Set<SlideRecord> | undefined;
  /** The window in the page, until the collection changes */
  let current: unknown[] = [];
  const placement: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };

  const make = (record: SlideRecord): HTMLElement =>
    createSlideElement(prefix, { ...record.slide, loading: loadingOf(record) }, record.index);
  /**
   * The author's name of a slide, its place and the total: most of the slides
   * are not in the page to be counted. Native scrolling, whose slides all are,
   * says the place of a slide without a name alone.
   */
  const nameOf = ({ slide, index }: SlideRecord): string => {
    const name = slide.title?.trim() || slide.alt?.trim();
    return `${name ? `${name}, ` : ""}${index + 1} of ${records.length}`;
  };
  const label = (record: SlideRecord): void => {
    const { element, index } = record;
    if (!element) return;
    element.dataset.index = String(index);
    element.setAttribute("aria-label", nameOf(record));
    element.querySelector(`.${host.getClass("carousel")}__image`)?.setAttribute("loading", loadingOf(record));
  };
  /** Gives up an element: the next time, the slide is drawn again. */
  const drop = (record: SlideRecord): void => {
    kept?.delete(record);
    record.element?.remove();
    record.element = null;
  };
  const mount = (record: SlideRecord): void => {
    if (!kept?.delete(record)) record.element = make(record);
    record.told = null;
    label(record);
  };
  const unmount = (record: SlideRecord): void => {
    record.element!.remove();
    (kept ??= new Set()).add(record);
    if (kept.size > KEPT) drop(kept.values().next().value!);
  };

  /**
   * Puts a window in the page and returns whether that changed it. What stays in
   * the window is not touched, and the focused slide never is, so it keeps its
   * focus. The order in the page is that of the strip.
   */
  const reconcile = (first: number, last: number, endless: boolean, pins: Pins): boolean => {
    const next = [first, last, ...pins];
    if (next.every((value, i) => value === current[i])) return false;
    current = next;
    const count = records.length;
    const wanted = new Set<SlideRecord>();
    for (let at = endless ? first : Math.max(0, first); at <= (endless ? last : Math.min(count - 1, last)); at++) {
      const record = records[((at % count) + count) % count]!;
      record.occurrence = at;
      wanted.add(record);
    }
    for (const pin of pins) {
      if (!pin || wanted.has(pin) || records[pin.index] !== pin) continue;
      // The occurrence nearest the window
      pin.occurrence = endless ? pin.index + count * Math.round(((first + last) / 2 - pin.index) / count) : pin.index;
      wanted.add(pin);
    }
    let changed = false;
    for (const record of mounted) {
      if (wanted.has(record)) continue;
      unmount(record);
      changed = true;
    }
    const before = mounted;
    mounted = [...wanted].sort((a, b) => a.occurrence - b.occurrence);
    for (const record of mounted) {
      if (before.includes(record)) continue;
      mount(record);
      changed = true;
    }
    // Round a short lap the slides in the page stay the same and change places.
    if (!changed && mounted.every((record, i) => record === before[i])) return false;
    // Placed around the focused slide, which is not moved, as that would take its
    // focus; or around one in the middle, so that those at the ends move.
    const stay = mounted.filter((record) => before.includes(record));
    const pivot = Math.max(0, mounted.indexOf(pins[0] && wanted.has(pins[0]) ? pins[0] : stay[stay.length >> 1]!));
    const put = (i: number): void => {
      const element = mounted[i]!.element!;
      const after = mounted[i + 1]?.element ?? null;
      if (element.parentNode !== layer || element.nextSibling !== after) layer.insertBefore(element, after);
    };
    if (mounted.length && mounted[pivot]!.element!.parentNode !== layer) layer.append(mounted[pivot]!.element!);
    for (let i = mounted.length - 1; i > pivot; i--) put(i);
    for (let i = pivot - 1; i >= 0; i--) put(i);
    return true;
  };

  const placeOne = (record: SlideRecord, layout: Layout, sign: number, shown: boolean): void => {
    const element = record.element!;
    let { told } = record;
    if (!told) {
      told = record.told = [NaN, NaN, NaN, NaN];
      element.style[vertical ? "height" : "width"] = `${layout.itemSize}px`;
      element.style[vertical ? "width" : "height"] = "";
      // The slides start at the inline-start edge, and the translation is negated.
      element.style.left = sign < 0 ? "auto" : "";
      element.style.right = sign < 0 ? "0" : "";
    }
    const { start, inset, fade, offscreen } = placement;
    const hidden = offscreen && !shown ? 1 : 0;
    if (told[3] !== hidden) {
      told[3] = hidden;
      element.style.visibility = hidden ? "hidden" : "";
    }
    if (hidden) return;
    if (told[0] !== start) {
      told[0] = start;
      element.style.transform = transformOf(start, sign, vertical);
    }
    if (told[1] !== inset) {
      told[1] = inset;
      element.style.clipPath = clipOf(inset, vertical, corner);
      element.style.setProperty(insetProperty, insetOf(inset, vertical));
    }
    if (told[2] !== fade) {
      told[2] = fade;
      element.style.setProperty(fadeProperty, fade.toFixed(3));
    }
  };

  const reindex = (): void => {
    current = [];
    records.forEach((record, index) => { record.index = index; });
    mounted.forEach(label);
  };
  const changed = (): void => {
    reindex();
    onChange();
  };
  const place = (index: number | undefined): number =>
    index !== undefined && index >= 0 && index <= records.length ? index : records.length;
  const api: SlidesAPI = {
    addSlide: (slide, index) => api.addSlides([slide], index),
    addSlides(added, index) {
      if (!added.length) return api;
      const made = added.map(toRecord);
      records.splice(place(index), 0, ...made);
      changed();
      return api;
    },
    removeSlide(index) {
      const [record] = index >= 0 ? records.splice(index, 1) : [];
      if (!record) return api;
      record.index = -1;
      mounted = mounted.filter((other) => other !== record);
      reindex();
      drop(record);
      onChange();
      return api;
    },
    updateSlide(index, slide) {
      const record = records[index];
      if (!record) return api;
      record.slide = check(slide);
      record.element?.replaceChildren(...make(record).childNodes);
      label(record);
      return api;
    },
    getSlide: (index) => records[index]?.slide ?? null,
    getCount: () => records.length,
    /** The slides in the page now, in order: the window, not the collection. */
    getElements: () => mounted.map(({ element }) => element!),
  };

  records = (config.slides ?? []).map(toRecord);
  reindex();
  if (adopted) {
    for (const element of adopted) {
      const index = Number(element.dataset.index);
      const record = records[index];
      if (!record || record.element || String(index) !== element.dataset.index
        || element.localName !== "div" || element.className !== `${prefix}__item`
        || element.getAttribute("role") !== "group" || element.getAttribute("aria-roledescription") !== "slide"
        || element.tabIndex !== 0) continue;
      const expected = make(record);
      // The declarations may have changed since serialization. Keep the
      // wrapper when it still describes this slot and refresh stale content.
      if (!sameChildren(element, expected)) element.replaceChildren(...expected.childNodes);
      record.element = element;
      label(record);
      layer.append(element);
      mounted.push(record);
    }
  }

  return {
    api,
    scroller,
    layer,
    nameOf,
    records,
    /** The slide an event happened on */
    recordOf(target: EventTarget | null | undefined): SlideRecord | null {
      return mounted.find(({ element }) => element!.contains(target as Node | null)) ?? null;
    },
    /**
     * Draws the strip at a position, and returns whether the window in the page
     * changed. Pinned slides are mounted and shown, wherever they are; the first
     * is the focused one.
     */
    draw(layout: Layout, position: number, sign: number, pins: Pins, preview?: { limit: number; index: number }): boolean {
      let [first, last] = layout.range(position);
      if (preview && last - first + 1 > preview.limit) {
        const occurrence = layout.stops.bounds ? preview.index
          : preview.index + records.length * Math.round(((first + last) / 2 - preview.index) / records.length);
        first = Math.max(first, Math.min(last - preview.limit + 1, occurrence - Math.floor(preview.limit / 2)));
        last = first + preview.limit - 1;
      }
      const changed = reconcile(first, last, !layout.stops.bounds, pins);
      const at = layout.place(position);
      for (const record of mounted) {
        at(record.occurrence, placement);
        placeOne(record, layout, sign, pins.includes(record));
      }
      return changed;
    },
    /** Every element is told everything again: the layout or the direction is another one. */
    invalidate(): void {
      current = [];
      for (const record of mounted) record.told = null;
    },
    clear(): void {
      reconcile(0, -1, false, []);
    },
  };
};

export type Slides = ReturnType<typeof createSlides>;
