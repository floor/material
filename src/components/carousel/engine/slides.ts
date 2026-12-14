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
  /** What the element was last told: visible edge, span, fade, hidden, leading-band clip, mask inset, clip */
  told: [edge: number, span: number, fade: number, hidden: number, leadClip: number, inset: number, clip: string | null] | null;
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
/** What a slide holds that can take focus: put it out of the tab order while the slide is off screen. */
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";
const setInnerTabIndex = (root: HTMLElement, off: boolean): void => {
  for (const el of root.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (off) {
      if (el.dataset.axTab === undefined) el.dataset.axTab = el.getAttribute("tabindex") ?? "";
      el.setAttribute("tabindex", "-1");
    } else if (el.dataset.axTab !== undefined) {
      const previous = el.dataset.axTab;
      if (previous) el.setAttribute("tabindex", previous);
      else el.removeAttribute("tabindex");
      delete el.dataset.axTab;
    }
  }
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
  // Full-screen shows its keyline with a clip-path on the item, and the clip
  // takes the item's outward focus ring with it. The ring is painted on an
  // unclipped sibling at the focused item's visible keyline instead, so the
  // item box, and the image and custom content laid out in it, keep the
  // placement size the clip was cut for (#1613).
  const focusRing = document.createElement("div");
  focusRing.className = `${prefix}__focus-ring`;
  focusRing.setAttribute("aria-hidden", "true");
  let ringMounted = false;
  scroller.addEventListener("focusout", () => { focusRing.style.display = "none"; });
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
    record.origin = 0;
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

  const placeOne = (record: SlideRecord, layout: Layout, sign: number, shown: boolean, leadingBand: number): void => {
    const element = record.element!;
    let { told } = record;
    if (!told) {
      told = record.told = [NaN, NaN, NaN, NaN, NaN, NaN, null];
      element.style[vertical ? "width" : "height"] = "";
      const origin = vertical ? 0 : record.origin ?? 0;
      // The slides start at the inline-start edge, and the translation is negated.
      element.style.left = sign < 0 ? "auto" : origin ? `${origin}px` : "";
      element.style.right = sign < 0 ? `${origin}px` : "";
    }
    const { start, inset, fade, offscreen } = placement;
    const hidden = offscreen && !shown ? 1 : 0;
    if (told[3] !== hidden) {
      told[3] = hidden;
      // #1587: an off-screen slide stays in the accessibility tree — the reader
      // reaches it as "N of M" — so its paint is clipped, not its visibility.
      // It and whatever it holds leave the tab order while off screen, so Tab
      // stays on what is on screen, and come back when it is drawn again.
      // https://m3.material.io/components/carousel/accessibility, read 2026-12-12.
      element.toggleAttribute("data-offscreen", hidden === 1);
      element.setAttribute("tabindex", hidden ? "-1" : "0");
      setInnerTabIndex(element, hidden === 1);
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
    // One source for the property, so hiding always wins.
    const clip = offscreen
      ? "inset(50%)"
      : vertical
        ? (inset > 0 ? `inset(${inset}px 0px round ${corner})` : "")
        : leadClip > 0
          ? (sign < 0 ? `inset(0 0 0 ${leadClip}px)` : `inset(0 ${leadClip}px 0 0)`)
          : "";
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
      const next = check(slide);
      const resized = next.itemWidth !== record.slide.itemWidth;
      record.slide = next;
      record.element?.replaceChildren(...make(record).childNodes);
      label(record);
      if (resized) onChange();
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
    draw(layout: Layout, position: number, sign: number, pins: Pins, preview?: { limit: number; index: number }, leadingBand = 0): boolean {
      // Only this frame's focused record may show the ring: hide it and let
      // its own placement below bring it back.
      if (ringMounted) focusRing.style.display = "none";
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
        // Release a preview inset only while its style is still unwritten. A later
        // draw keeps the anchor: the cached style rewrites the transform and leaves
        // the old left in place, so clearing the anchor there would add the inset twice.
        if (!record.told && sign > 0 && record.origin && Math.abs(placement.start + placement.inset - record.origin) <= 0.5) record.origin = 0;
        placeOne(record, layout, sign, pins.includes(record), leadingBand);
      }
      return changed;
    },
    /** Preserves each adopted preview slide's inline-start layout anchor across upgrade. */
    anchor(rtl: boolean): void {
      if (vertical) return;
      for (const record of mounted) {
        const value = Number.parseFloat(getComputedStyle(record.element!)[rtl ? "right" : "left"]);
        if (Number.isFinite(value)) record.origin = value;
      }
    },
    /** Every element is told everything again: the layout or the direction is another one. */
    invalidate(clearOrigin = false): void {
      current = [];
      for (const record of mounted) {
        record.told = null;
        if (clearOrigin) record.origin = 0;
      }
    },
    clear(): void {
      focusRing.style.display = "none";
      reconcile(0, -1, false, []);
    },
  };
};

export type Slides = ReturnType<typeof createSlides>;
