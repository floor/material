// src/components/carousel/engine/slides.ts
//
// The windowed renderer: every record is data, and only the slides near the
// position have an element. A slide that leaves the window takes its element
// out of the page with it, and the last ones out are kept as they are: a
// slide that comes back soon has its picture decoded and its content alive.

import type { CarouselConfig, CarouselSlide, SlidesAPI } from "../types";
import { createSlideElement, setInnerTabIndex } from "../features/slides";
import { getHTMLPolicy } from "../../../core/dom/html";
import { createWindow, type Slot } from "../../../core/scroll/window";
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
  /** What the element was last told: visible edge, span, fade, hidden, leading-band clip, mask inset, clip, out-of-tab */
  told: [edge: number, span: number, fade: number, hidden: number, leadClip: number, inset: number, clip: string | null, outOfTab: number] | null;
  /** Inline-start layout anchor preserved from an adopted server preview */
  origin?: number;
}

export const PREVIEW_STYLE = "data-mtrl-carousel-preview";

const transformOf = (start: number, sign: number, vertical: boolean): string =>
  vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset: number, vertical: boolean): string => vertical ? `${inset}px 0` : `0 ${inset}px`;

type Pins = Array<SlideRecord | null | undefined>;

interface Host {
  element: HTMLElement;
  getClass: (name: string) => string;
}

export interface SlidesOptions {
  config: CarouselConfig;
  vertical: boolean;
  corner: string;
  /** Contained horizontal layout: an item paints only inside the padded content box */
  clipContent?: boolean | (() => boolean);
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

const slot = (key: SlideRecord): Slot<SlideRecord> => ({ key, index: key.index, occurrence: key.occurrence });
const unmount = (element: HTMLElement): void => element.remove();
const dispose = (_: HTMLElement, { key }: Slot<SlideRecord>): void => { key.element = null; };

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

const setTabOrder = (element: HTMLElement, outOfTab: boolean): void => {
  element.tabIndex = outOfTab ? -1 : 0;
  setInnerTabIndex(element, outOfTab);
};

export const createSlides = (host: Host, { config, vertical, corner, clipContent, onChange }: SlidesOptions, adopted?: readonly HTMLElement[]) => {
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
  // Full-screen shows its keyline with a clip-path on the item, and the clip
  // takes the item's outward focus ring with it. The ring is painted on an
  // unclipped sibling at the focused item's visible keyline instead, so the
  // item box, and the image and custom content laid out in it, keep the
  // placement size the clip was cut for (#1613).
  const focusRing = document.createElement("div");
  focusRing.className = `${prefix}__focus-ring`;
  focusRing.setAttribute("aria-hidden", "true");
  let ringMounted = false;
  scroller.appendChild(track);
  host.element.appendChild(scroller);
  const insetProperty = `--${config.prefix}-carousel-inset`;
  const fadeProperty = `--${config.prefix}-carousel-fade`;
  // The visible keyline is narrower than the item's placement size while an
  // item moves through a contained layout. The content is laid out at the
  // placement size and shifted by this inset, so the mask crops it instead of
  // scaling it (#1595). The offset carries the sign: the shift is towards the
  // inline start of the strip.
  const maskInsetProperty = `--${config.prefix}-carousel-mask-inset`;
  const maskOffsetProperty = `--${config.prefix}-carousel-mask-offset`;

  const records = (config.slides ?? []).map(toRecord);
  records.forEach((record, index) => { record.index = index; });
  let revision = 0;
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
    element.classList.toggle(`${prefix}__item--outlined`, !!record.slide.outlined);
    element.setAttribute("aria-label", nameOf(record));
    const disabled = Boolean(record.slide.disabled);
    element.classList.toggle(`${host.getClass("carousel")}__item--disabled`, disabled);
    if (disabled) {
      element.setAttribute("aria-disabled", "true");
      element.tabIndex = -1;
    } else element.removeAttribute("aria-disabled");
    element.querySelector(`.${host.getClass("carousel")}__image`)?.setAttribute("loading", loadingOf(record));
  };
  const seed: [Slot<SlideRecord>, HTMLElement][] = [];
  if (adopted) {
    for (const element of adopted) {
      const index = Number(element.dataset.index);
      const record = records[index];
      if (!record || record.element || String(index) !== element.dataset.index
        || element.localName !== "div" || !element.classList.contains(`${prefix}__item`)
        || element.getAttribute("role") !== "group" || element.getAttribute("aria-roledescription") !== "slide"
        || (!record.slide.disabled && element.tabIndex !== 0)) continue;
      const expected = make(record);
      // The declarations may have changed since serialization. Keep the
      // wrapper when it still describes this slot and refresh stale content.
      if (!sameChildren(element, expected)) element.replaceChildren(...expected.childNodes);
      record.element = element;
      label(record);
      layer.append(element);
      seed.push([slot(record), element]);
    }
  }

  const strip = createWindow<SlideRecord, HTMLElement>({
    keep: KEPT,
    mount({ key: record }, reusable) {
      record.element = reusable ?? make(record);
      record.told = null;
      record.origin = 0;
      label(record);
      return record.element;
    },
    unmount, dispose,
    order(nodes, fixed) {
      if (!nodes.length) return;
      // Insert on each side so the focused slide never leaves the document.
      const pivot = fixed ? nodes.indexOf(fixed) : 0;
      const put = (i: number): void => {
        const element = nodes[i]!;
        const after = nodes[i + 1] ?? null;
        if (element.parentNode !== layer || element.nextSibling !== after) layer.insertBefore(element, after);
      };
      if (nodes[pivot]!.parentNode !== layer) layer.append(nodes[pivot]!);
      for (let i = nodes.length - 1; i > pivot; i--) put(i);
      for (let i = pivot - 1; i >= 0; i--) put(i);
    },
  }, seed);

  const placeOne = (record: SlideRecord, layout: Layout, sign: number, shown: boolean, leadingBand: number, viewport: number): void => {
    const element = record.element!;
    let { told } = record;
    if (!told) {
      told = record.told = [NaN, NaN, NaN, NaN, NaN, NaN, null, NaN];
      element.style[vertical ? "width" : "height"] = "";
      const origin = vertical ? 0 : record.origin ?? 0;
      // The slides start at the inline-start edge, and the translation is negated.
      element.style.left = sign < 0 ? "auto" : origin ? `${origin}px` : "";
      element.style.right = sign < 0 ? `${origin}px` : "";
    }
    const { start, inset, fade, offscreen } = placement;
    const hidden = offscreen && !shown ? 1 : 0;
    const outOfTab = hidden || record.slide.disabled ? 1 : 0;
    if (told[3] !== hidden) {
      told[3] = hidden;
      // #1587: an off-screen slide stays in the accessibility tree — the reader
      // reaches it as "N of M" — so its paint is clipped, not its visibility.
      // It and whatever it holds leave the tab order while off screen, so Tab
      // stays on what is on screen, and come back when it is drawn again.
      // https://m3.material.io/components/carousel/accessibility, read 2026-12-12.
      element.toggleAttribute("data-offscreen", hidden === 1);
    }
    if (told[7] !== outOfTab) {
      told[7] = outOfTab;
      setTabOrder(element, outOfTab === 1);
    }
    // The box is the visible keyline, so the focus ring can sit 2px outside it.
    // told[0] is that edge and told[1] its span, which the clip leaves in
    // full-screen: start and inset can move by the same amount and leave the
    // edge where it is while the width changes.
    const visual = start + inset;
    const span = Math.max(0, (placement.size ?? layout.itemSize) - inset * 2);
    const end = visual + span;
    // Full-screen is one edge-to-edge item that scrolls vertically: its box is
    // the placement size, and the keyline is shown by the clip, as it was
    // before the focus-ring change. A box that shrank with the keyline would
    // resize the item and its image on every frame. (#1595)
    const edge = vertical ? start : visual;
    const boxSpan = vertical ? layout.itemSize : span;
    // What paints of the box inside the strip: the keyline the clip leaves.
    const paintStart = visual;
    const paintSpan = vertical ? Math.max(0, layout.itemSize - inset * 2) : span;
    // At rest in a looping uncontained strip, clip any wrapped item's suffix
    // that intersects the leading [0, leadingBand) padding band (#1523).
    const leadClip = leadingBand > 0 && !vertical && visual < leadingBand - 0.5 && end > 0
      ? Math.min(span, end)
      : 0;
    if (told[0] !== paintStart || told[1] !== paintSpan) {
      told[0] = paintStart;
      told[1] = paintSpan;
      const origin = vertical ? 0 : record.origin ?? 0;
      element.style.transform = transformOf(edge - origin, sign, vertical);
      element.style[vertical ? "height" : "width"] = `${boxSpan}px`;
      element.style.setProperty(insetProperty, insetOf(0, vertical));
    }
    if (told[5] !== inset) {
      told[5] = inset;
      element.style.setProperty(maskInsetProperty, `${inset}px`);
      element.style.setProperty(maskOffsetProperty, `${sign < 0 ? inset : -inset}px`);
    }
    // Every off-screen slide — pinned or not — is clipped to nothing so no
    // anchor sliver or focus outline paints inside the 16dp padding (#1618),
    // while staying in the accessibility tree (#1587). Pinning keeps a slide
    // mounted and in the tab order (above), never painted off screen.
    // Otherwise full-screen's keyline clip or the leading band's clip stands.
    // A contained horizontal item can keep the small-item minimum width while
    // it slides past the container's edge; the content box clips whatever of
    // its box lies past either edge (#1871). One source for the property, so
    // hiding always wins.
    let contentClip = "";
    const clipsContent = typeof clipContent === "function" ? clipContent() : clipContent === true;
    if (clipsContent && !vertical && viewport > 0 && (visual < -0.001 || visual + span > viewport + 0.001)) {
      const low = Math.max(0, -visual);
      const high = Math.max(0, visual + span - viewport);
      const left = sign < 0 ? high : low;
      const right = sign < 0 ? low : high;
      contentClip = `inset(0 ${right}px 0 ${left}px)`;
    }
    const clip = offscreen
      ? "inset(50%)"
      : vertical
        ? (inset > 0 ? `inset(${inset}px 0px round ${corner})` : "")
        : contentClip || (leadClip > 0
          ? (sign < 0 ? `inset(0 0 0 ${leadClip}px)` : `inset(0 ${leadClip}px 0 0)`)
          : "");
    if (told[4] !== leadClip || told[6] !== clip) {
      told[4] = leadClip;
      told[6] = clip;
      element.style.clipPath = clip;
    }
    if (told[2] !== fade) {
      told[2] = fade;
      element.style.setProperty(fadeProperty, fade.toFixed(3));
    }
    // Full-screen paints its keyline with the item's clip, which takes the
    // outward focus ring with it; the ring is drawn on the unclipped sibling at
    // this same visible keyline instead (#1613).
    if (vertical && !offscreen && paintSpan >= 1 && (element.getRootNode() as Document | ShadowRoot).activeElement === element) {
      let focusVisible = false;
      try {
        focusVisible = element.matches(":focus-visible");
      } catch {
        focusVisible = false;
      }
      if (focusVisible) {
        if (!ringMounted) {
          track.append(focusRing);
          ringMounted = true;
        }
        focusRing.style.display = "block";
        focusRing.style.height = `${paintSpan}px`;
        focusRing.style.transform = transformOf(visual, 1, true);
        focusRing.style.borderRadius = corner;
      }
    }
  };

  const reindex = (): void => {
    revision++;
    records.forEach((record, index) => { record.index = index; });
    for (const { slot } of strip.entries) label(slot.key);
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
      strip.forget(record);
      reindex();
      onChange();
      return api;
    },
    updateSlide(index, slide) {
      const record = records[index];
      if (!record) return api;
      const next = check(slide);
      const resized = next.itemWidth !== record.slide.itemWidth;
      record.slide = next;
      const element = record.element;
      if (element) {
        element.replaceChildren(...make(record).childNodes);
        label(record);
        const outOfTab = Boolean(next.disabled) || element.hasAttribute("data-offscreen");
        setTabOrder(element, outOfTab);
        if (record.told) record.told[7] = Number(outOfTab);
      }
      if (resized) onChange();
      return api;
    },
    getSlide: (index) => records[index]?.slide ?? null,
    getCount: () => records.length,
    /** The slides in the page now, in order: the window, not the collection. */
    getElements: () => strip.entries.map(({ node }) => node),
  };

  return {
    api,
    scroller,
    layer,
    nameOf,
    records,
    /** The slide an event happened on */
    recordOf(target: EventTarget | null | undefined): SlideRecord | null {
      return strip.entries.find(({ node }) => node.contains(target as Node | null))?.slot.key ?? null;
    },
    /**
     * Draws the strip at a position, and returns whether the window in the page
     * changed. Pinned slides are mounted and shown, wherever they are; the first
     * is the focused one.
     */
    draw(layout: Layout, position: number, sign: number, pins: Pins, preview?: { limit: number; index: number }, leadingBand = 0, extent = 0): boolean {
      // Only this frame's focused record may show the ring: hide it and let
      // its own placement below bring it back.
      if (ringMounted) focusRing.style.display = "none";
      const at = layout.place(position);
      return strip.update({
        count: records.length, revision, loop: !layout.stops.bounds, identity: "key",
        key: index => records[index]!, range: layout.range, preview,
      }, position, extent, pins.map(pin => pin && slot(pin)), (_, { key: record, occurrence }) => {
        record.occurrence = occurrence;
        at(occurrence, placement);
        // Release a preview inset only while its style is still unwritten. A later
        // draw keeps the anchor: the cached style rewrites the transform and leaves
        // the old left in place, so clearing the anchor there would add the inset twice.
        if (!record.told && sign > 0 && record.origin && Math.abs(placement.start + placement.inset - record.origin) <= 0.5) record.origin = 0;
        placeOne(record, layout, sign, pins.includes(record), leadingBand, extent);
      });
    },
    /** Preserves each adopted preview slide's inline-start layout anchor across upgrade. */
    anchor(rtl: boolean): void {
      if (vertical) return;
      for (const { slot: { key: record } } of strip.entries) {
        const value = Number.parseFloat(getComputedStyle(record.element!)[rtl ? "right" : "left"]);
        if (Number.isFinite(value)) record.origin = value;
      }
    },
    /** Every element is told everything again: the layout or the direction is another one. */
    invalidate(clearOrigin = false): void {
      revision++;
      for (const { slot: { key: record } } of strip.entries) {
        record.told = null;
        if (clearOrigin) record.origin = 0;
      }
    },
    clear(): void {
      focusRing.style.display = "none";
      strip.clear();
    },
    // The public slides API still exposes the last frame after teardown.
    destroy: () => strip.destroy(true),
  };
};

export type Slides = ReturnType<typeof createSlides>;
