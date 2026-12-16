// src/components/carousel/features/slides.ts
//
// Builds and maintains the carousel items. Each item is a focusable group.
// The author's label (the slide title, or alt text when there is no title)
// is the accessible name. "n of total" is only for a slide with neither.
// Sizes and positions are set by the engine.

import { CarouselConfig, CarouselSlide, SlidesAPI } from "../types";
import { safeUrl } from "../../../core/utils/url";

import { setHTML } from "../../../core/dom/html";

/**
 * The source of a slide's image. An `img` cannot run script, so a `data:image/`
 * URL is safe here even though `safeUrl` refuses `data:` for links and controls.
 */
const imageSrc = (url: string): string => {
  // eslint-disable-next-line no-control-regex
  const trimmed = url.replace(/[\u0000- ]/g, "");
  return /^data:image\//i.test(trimmed) ? url : safeUrl(url);
};

const fill = (el: HTMLElement, slide: CarouselSlide, index: number, prefix: string): void => {
  el.replaceChildren();
  if (slide.content !== undefined) {
    if (typeof slide.content === "string") setHTML(el, slide.content);
    else el.appendChild(slide.content);
    return;
  }
  if (slide.image) {
    const img = document.createElement("img");
    img.className = `${prefix}__image`;
    img.src = imageSrc(slide.image);
    img.alt = slide.alt ?? slide.title ?? "";
    img.draggable = false;
    img.setAttribute("loading", slide.loading ?? (index === 0 ? "eager" : "lazy"));
    if (slide.decoding) img.setAttribute("decoding", slide.decoding);
    // The intrinsic size reserves the box before the file arrives; the
    // properties write the same width/height attributes.
    if (slide.width !== undefined) img.width = slide.width;
    if (slide.height !== undefined) img.height = slide.height;
    el.appendChild(img);
  }
  if (slide.title || slide.description || slide.buttonText) {
    const content = document.createElement("div");
    content.className = `${prefix}__content`;
    if (slide.title) {
      const title = document.createElement("div");
      title.className = `${prefix}__title`;
      title.textContent = slide.title;
      content.appendChild(title);
    }
    if (slide.description) {
      const description = document.createElement("div");
      description.className = `${prefix}__description`;
      description.textContent = slide.description;
      content.appendChild(description);
    }
    if (slide.buttonText) {
      const button = document.createElement("a");
      button.className = `${prefix}__button`;
      button.textContent = slide.buttonText;
      if (slide.buttonUrl) button.href = safeUrl(slide.buttonUrl);
      content.appendChild(button);
    }
    el.appendChild(content);
  }
};

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";

/** Moves focusable descendants of a slide out of (or back into) sequential tab order. */
export const setInnerTabIndex = (root: HTMLElement, off: boolean): void => {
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

/**
 * One slide element. The class, the role and the children come from the
 * slide. The engine writes the index, the accessible name and the image's
 * loading at mount, which is what a slides feature would have written first.
 */
export const createSlideElement = (prefix: string, slide: CarouselSlide, index: number): HTMLElement => {
  const el = document.createElement("div");
  el.className = `${prefix}__item${slide.disabled ? ` ${prefix}__item--disabled` : ""}${slide.outlined ? ` ${prefix}__item--outlined` : ""}`;
  el.setAttribute("role", "group");
  el.setAttribute("aria-roledescription", "slide");
  if (slide.disabled) el.setAttribute("aria-disabled", "true");
  el.tabIndex = slide.disabled ? -1 : 0;
  fill(el, slide, index, prefix);
  if (slide.disabled) setInnerTabIndex(el, true);
  return el;
};

export interface SlidesComponent {
  element: HTMLElement;
  getClass: (name: string) => string;
  /** Scroll container holding the track */
  scroller: HTMLElement;
  /** Positioned parent of the items' viewport layer */
  track: HTMLElement;
  /** Viewport-sized layer the items live in, pinned by the stylesheet */
  layer: HTMLElement;
  slides: SlidesAPI;
  slideElements: HTMLElement[];
  /** Registers the callback run when items are added or removed */
  onSlidesChanged: (handler: () => void) => void;
  [key: string]: unknown;
}

export const withSlides = (config: CarouselConfig) => <C extends { element: HTMLElement; getClass: (name: string) => string }>(component: C): C & SlidesComponent => {
  const prefix = component.getClass("carousel");

  const scroller = document.createElement("div");
  scroller.className = `${prefix}__scroller`;
  const track = document.createElement("div");
  track.className = `${prefix}__track`;
  // The items sit in a layer the size of the scroller, which the engine
  // positions: an item's transform is its placement.
  const layer = document.createElement("div");
  layer.className = `${prefix}__layer`;
  track.appendChild(layer);
  scroller.appendChild(track);
  component.element.appendChild(scroller);

  const slideData: CarouselSlide[] = [];
  const slideElements: HTMLElement[] = [];
  const enhanced = component as C & SlidesComponent;
  let slidesChanged: (() => void) | undefined;

  const relabel = (): void => {
    const total = slideElements.length;
    slideElements.forEach((el, i) => {
      const slide = slideData[i]!;
      el.dataset.index = String(i);
      el.setAttribute("aria-label", slide.title?.trim() || slide.alt?.trim() || `${i + 1} of ${total}`);
      // The loading default follows the position: the opening slide is eager,
      // every other slide lazy. An explicit per-slide value wins.
      const img = el.querySelector(`.${prefix}__image`);
      if (img && !slide.loading) img.setAttribute("loading", i === 0 ? "eager" : "lazy");
    });
  };

  const changed = (): void => {
    relabel();
    slidesChanged?.();
  };

  const slides: SlidesAPI = {
    addSlide(slide, index) {
      const at = index !== undefined && index >= 0 && index <= slideData.length ? index : slideData.length;
      const el = createSlideElement(prefix, slide, at);
      slideData.splice(at, 0, slide);
      if (at < slideElements.length) {
        layer.insertBefore(el, slideElements[at]!);
        slideElements.splice(at, 0, el);
      } else {
        layer.appendChild(el);
        slideElements.push(el);
      }
      changed();
      return slides;
    },
    addSlides(added, index) {
      if (!added.length) return slides;
      const at = index !== undefined && index >= 0 && index <= slideData.length ? index : slideData.length;
      const elements = added.map((slide, offset) => createSlideElement(prefix, slide, at + offset));
      const fragment = document.createDocumentFragment();
      fragment.append(...elements);
      layer.insertBefore(fragment, slideElements[at] ?? null);
      slideData.splice(at, 0, ...added);
      slideElements.splice(at, 0, ...elements);
      // Once for all of them: one at a time, each insertion relabels and
      // lays out the whole collection again.
      changed();
      return slides;
    },
    removeSlide(index) {
      if (index < 0 || index >= slideElements.length) return slides;
      layer.removeChild(slideElements[index]!);
      slideElements.splice(index, 1);
      slideData.splice(index, 1);
      changed();
      return slides;
    },
    updateSlide(index, slide) {
      if (index < 0 || index >= slideElements.length) return slides;
      slideData[index] = slide;
      fill(slideElements[index]!, slide, index, prefix);
      relabel();
      return slides;
    },
    getSlide: (index) => slideData[index] ?? null,
    getCount: () => slideData.length,
    getElements: () => slideElements.slice(),
  };

  enhanced.scroller = scroller;
  enhanced.track = track;
  enhanced.layer = layer;
  enhanced.slides = slides;
  enhanced.slideElements = slideElements;
  enhanced.onSlidesChanged = (handler) => {
    slidesChanged = handler;
  };

  (config.slides ?? []).forEach((slide, i) => {
    const el = createSlideElement(prefix, slide, i);
    slideData.push(slide);
    slideElements.push(el);
    layer.appendChild(el);
  });
  relabel();

  return enhanced;
};
