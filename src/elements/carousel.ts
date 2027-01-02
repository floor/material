// src/elements/carousel.ts
/**
 * `<m-carousel>` with `<m-carousel-item>` children.
 *
 * Each `<m-carousel-item>` declares one item (`src`, `alt`, `width`, `height`,
 * `loading`, `decoding`, `description`, `button-text`, `button-url`, `value`,
 * `item-width`, `disabled`, `outlined`, and its name). `label` names the item. `title` does when `label` is absent.
 * Otherwise its text is the name. The carousel reads them into the factory's
 * config and updates in place when they change; the children stay where the
 * framework put them. `width` and `height` are the image's intrinsic pixels.
 * `item-width` is the item's layout width on an uncontained carousel.
 * `loading` and `decoding` are carried the same way; omitted, the factory
 * keeps its defaults. Arrow keys, Home, End, and Tab skip disabled items,
 * and Enter cannot activate them.
 *
 * `variant` and the sizing attributes have no setter on the carousel:
 * changing one recreates it. `index` on `<m-carousel>` is the default current
 * item, which moves the live one until the user or script changes it; the
 * `index` property is the live one, and `change` reports the item the user
 * scrolls, swipes or arrows to.
 *
 * The carousel moves its slides itself and keeps only those near its
 * position in the page. `engine`, next.8's way to choose that, is accepted and
 * changes nothing. A server renders the opening window; the browser adopts
 * those slides and measures the carousel on upgrade.
 *
 * `loop` is the factory's option of that name: the strip has no ends.
 * Use `no-snap` or `snap="false"` to stop between slides. Without either
 * attribute the factory defaults apply: uncontained carousels coast and
 * other variants snap. Set `snap` to enable it for an uncontained carousel.
 * Like `loop`, these options are read when the carousel is created. Changing
 * an attribute rebuilds the carousel.
 *
 * The carousel fills the host's height, as the factory fills its
 * container's: give `<m-carousel>` a height.
 *
 * Parts: `carousel`, `scroller`, `track`, `item`, `content`, `title`.
 *
 * @module elements
 */

import { shadowHost } from "../core/dom/shadow-host";
import { buildCarousel } from "../components/carousel/carousel";
import { PREVIEW_STYLE } from "../components/carousel/engine/slides";
import type { InitialCarouselRender } from "../components/carousel/engine/windowed";
import { markStaticServerMount } from "./lifecycle";
import { RENDERED_HOST_ATTRIBUTE } from "./styles";
import type { CarouselChangePayload, CarouselComponent, CarouselConfig, CarouselSlide } from "../components/carousel/types";
import {
  createDeclarationClass, defineElement, DEFAULT_PREFIX, type Config, type DefineOptions, type ElementAttributes,
  type ElementInstance, type ElementSpec,
} from "./define";

interface DeclaredItem {
  value: string;
  slide: CarouselSlide;
}

/** The factory's config, with the slides as the element declares them, and next.8's engine name. */
type CarouselElementConfig = Omit<CarouselConfig, "slides" | "engine"> & { slides?: DeclaredItem[]; engine?: string; initialRender?: InitialCarouselRender };

/** The value of each item, in order: the slides API knows items by index only. */
const itemValues = new WeakMap<CarouselComponent, string[]>();

/** `label` wins. `title` is the fallback. Text is the name only when neither is set. */
const itemName = (child: Element): string => {
  const label = child.getAttribute("label");
  if (label !== null) return label;
  const title = child.getAttribute("title")?.trim();
  if (title) return title;
  return (child.textContent ?? "").trim();
};

/** A number attribute, as the attribute reader parses one: missing or non-numeric stays unset. */
const declaredNumber = (child: Element, name: string): number | undefined => {
  const raw = child.getAttribute(name);
  if (raw === null) return undefined;
  const value = Number(raw);
  return Number.isNaN(value) ? undefined : value;
};

const declaredItems = (host: HTMLElement): DeclaredItem[] => {
  const itemTag = `${host.localName}-item`;
  const items: DeclaredItem[] = [];
  for (const child of Array.from(host.children)) {
    if (child.localName !== itemTag) continue;
    const title = itemName(child);
    const loading = child.getAttribute("loading");
    const decoding = child.getAttribute("decoding");
    // Always present, including `undefined`, so a later removal differs from the stored slide.
    // An unrecognised loading or decoding stays unset and the factory keeps its default.
    const slide: CarouselSlide = {
      image: child.getAttribute("src") ?? undefined,
      alt: child.getAttribute("alt") ?? undefined,
      width: declaredNumber(child, "width"),
      height: declaredNumber(child, "height"),
      loading: loading === "eager" || loading === "lazy" ? loading : undefined,
      decoding: decoding === "sync" || decoding === "async" || decoding === "auto" ? decoding : undefined,
      title: title || undefined,
      description: child.getAttribute("description") ?? undefined,
      buttonText: child.getAttribute("button-text") ?? undefined,
      buttonUrl: child.getAttribute("button-url") ?? undefined,
      itemWidth: declaredNumber(child, "item-width"),
      disabled: child.hasAttribute("disabled"),
      outlined: child.hasAttribute("outlined"),
    };
    items.push({ value: child.getAttribute("value") ?? (title || String(items.length)), slide });
  }
  return items;
};

const previews = new WeakMap<HTMLElement, InitialCarouselRender>();

const readCarousel = (host: HTMLElement): Config => {
  let initialRender = previews.get(host);
  if (initialRender) previews.delete(host);
  // The opening size is read on the server. The browser bundle only looks
  // the reader up; the server entry installs it on the bridge.
  const sized = (globalThis as unknown as Record<symbol, { carousel?: { size?: (host: HTMLElement) => Extract<InitialCarouselRender, { size: number }> | undefined } } | undefined>)[Symbol.for("mtrl.ssr")]
    ?.carousel?.size?.(host);
  if (sized) initialRender = sized;
  return {
    slides: declaredItems(host),
    ...(initialRender ? { initialRender } : {}),
    ...(host.hasAttribute("no-snap") ? { snap: false } : {}),
  } satisfies CarouselElementConfig;
};

const create = (config: CarouselElementConfig): CarouselComponent => {
  // `engine` is next.8's, and changes nothing.
  const { engine: _engine, slides: items = [], initialRender, ...options } = config;
  const component = buildCarousel({ ...options, slides: items.map((item) => item.slide) }, initialRender);
  itemValues.set(component, items.map((item) => item.value));
  return component;
};

const sameSlide = (a: CarouselSlide | null, b: CarouselSlide): boolean =>
  !!a && (Object.keys(b) as Array<keyof CarouselSlide>).every((key) => a[key] === b[key]);

/**
 * Applies the declared items in place through the slides API: removals,
 * insertions, moves and content changes. Keeps the component and its current
 * item. Returns false for a repeated value, which cannot say which item is
 * which, so the element rebuilds instead.
 */
const updateCarousel = (host: HTMLElement, component: CarouselComponent): boolean => {
  const declared = declaredItems(host);
  const wanted = declared.map((item) => item.value);
  if (new Set(wanted).size !== wanted.length) return false;
  const values = itemValues.get(component) ?? [];
  if (new Set(values).size !== values.length) return false;

  for (let i = values.length - 1; i >= 0; i--) {
    if (!wanted.includes(values[i] as string)) {
      component.removeSlide(i);
      values.splice(i, 1);
    }
  }
  declared.forEach(({ value, slide }, i) => {
    if (values[i] === value) {
      if (!sameSlide(component.slides.getSlide(i), slide)) component.slides.updateSlide(i, slide);
      return;
    }
    const from = values.indexOf(value);
    if (from !== -1) {
      component.removeSlide(from);
      values.splice(from, 1);
    }
    component.addSlide(slide, i);
    values.splice(i, 0, value);
  });
  itemValues.set(component, values);
  return true;
};

const carouselSpec = {
  name: "carousel",
  keep: {
    capture(root) {
      const host = shadowHost(root) as HTMLElement | null;
      if (!host?.hasAttribute(RENDERED_HOST_ATTRIBUTE)) return null;
      const layer = root.querySelector('[part="carousel"] > [part="scroller"] > [part="track"] > [part="layer"]');
      if (layer) {
        const style = root.querySelector<HTMLStyleElement>(`[part="carousel"] > style[${PREVIEW_STYLE}]`) ?? undefined;
        previews.set(host, { elements: Array.from(layer.children) as HTMLElement[], style });
      }
      return null;
    },
  },
  create: (config) => create(config as CarouselElementConfig),
  styles: ["carousel"],
  hostStyles: ":host{display:block}",
  attributes: {
    wheel: { type: "boolean", config: "wheel", update: (c, v) => void c.setWheel(!!v) },
    variant: { type: "string", config: "variant" },
    /** @deprecated next.8's engine name: accepted, and changes nothing. It keeps working throughout 3.x. */
    engine: { type: "string", config: "engine", update: () => {} },
    loop: { type: "boolean", config: "loop" },
    /** Snap to a slide on release. Omit to use the variant's default. */
    snap: { type: "boolean-value", config: "snap" },
    /** Disable snapping, including when `snap` is set. */
    "no-snap": { type: "boolean" },
    index: { type: "number", config: "initialSlide", update: (c, v) => void c.goTo(Number(v ?? 0)) },
    "item-width": { type: "number", config: "itemWidth" },
    gap: { type: "number", config: "gap" },
    padding: { type: "number", config: "padding" },
    "corner-radius": { type: "number", config: "cornerRadius" },
    "min-small-item-width": { type: "number", config: "minSmallItemWidth" },
    "max-small-item-width": { type: "number", config: "maxSmallItemWidth" },
    "aria-label": {
      type: "string",
      config: "ariaLabel",
      // The factory names an unnamed carousel "Carousel".
      update: (c, v) => c.element.setAttribute("aria-label", v === null ? "Carousel" : String(v)),
    },
  },
  properties: {
    index: {
      get: (c): number => c.getCurrentSlide(),
      set: (c, v) => void c.goTo(Number(v ?? 0)),
      config: "initialSlide",
    },
  },
  model: "index" as const,
  methods: ["next", "prev", "goTo"] as const,
  events: {
    change: {
      detail: (payload) => ({ value: (payload as CarouselChangePayload).value }),
    },
  },
  config: readCarousel,
  observeChildren: updateCarousel,
} satisfies ElementSpec<CarouselComponent>;

markStaticServerMount(carouselSpec);
export const carouselElement = defineElement<CarouselComponent>(carouselSpec);
export type CarouselSpec = typeof carouselSpec;
/** `<m-carousel>` as a ref or a query returns it. */
export type CarouselElement = ElementInstance<CarouselSpec, CarouselComponent>;

/**
 * `<m-carousel-item>` declares one item and renders nothing. `width` and
 * `height` are the image's intrinsic pixels. `loading` and `decoding` are
 * the image hints. `label` names it. `title` does when `label` is absent.
 * Otherwise its text is the name. `item-width` is the layout width, in px,
 * of this item on an uncontained carousel. `width` stays the image's
 * intrinsic width.
 */
export const carouselItemDeclaration = {
  name: "carousel-item",
  attributes: {
    value: { type: "string" },
    src: { type: "string" },
    alt: { type: "string" },
    width: { type: "number" },
    height: { type: "number" },
    loading: { type: "string" },
    decoding: { type: "string" },
    label: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    "button-text": { type: "string" },
    "button-url": { type: "string" },
    "item-width": { type: "number" },
    disabled: { type: "boolean" },
    outlined: { type: "boolean" },
  },
} as const;
export type CarouselItemAttributes = ElementAttributes<typeof carouselItemDeclaration>;

/** Registers `<m-carousel>` and `<m-carousel-item>` (or with another prefix). */
export const defineCarousel = (options?: DefineOptions): string => {
  const itemTag = `${options?.prefix ?? DEFAULT_PREFIX}-${carouselItemDeclaration.name}`;
  // Defined first, so items already in the page are upgraded before the
  // carousel reads them.
  if (!customElements.get(itemTag)) customElements.define(itemTag, createDeclarationClass(carouselItemDeclaration.attributes));
  return carouselElement.define(options);
};

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-carousel": CarouselElement;
    "m-carousel-item": HTMLElement & CarouselItemAttributes;
  }
}
