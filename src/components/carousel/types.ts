// src/components/carousel/types.ts
import type { ForwardedEventPayload } from "../../core/dom/create";
import type { BaseComponentConfig } from "../../core/config/component";
import type { ElementComponent } from "../../core/compose/component";
import type { EventComponent } from "../../core/compose/features/events";
import type { LifecycleComponent } from "../../core/compose/features/lifecycle";

/** Current item reported by programmatic navigation or native scrolling. */
export interface CarouselChangePayload {
  /** The current item's index, as `getValue()` returns it; every model event carries it */
  value: number;
}

/** Events emitted by the scroll feature and forwarded from the root. */
export interface CarouselEvents {
  change: (payload: CarouselChangePayload) => void;
  focus: (payload: ForwardedEventPayload<FocusEvent, HTMLElement>) => void;
  blur: (payload: ForwardedEventPayload<FocusEvent, HTMLElement>) => void;
}

export type CarouselVariant =
  | "multi-browse"
  | "uncontained"
  | "hero"
  | "hero-center"
  | "full-screen";

/**
 * Content of one carousel item. Either an image with optional text and a
 * call to action, or arbitrary content.
 */
export interface CarouselSlide {
  image?: string;
  /**
   * Alternative text for the image; empty when the image is decorative.
   * Non-empty alt text is the slide's accessible name when it has no title.
   */
  alt?: string;
  /**
   * Intrinsic width of the image in pixels, the `img`'s `width` attribute:
   * the ratio the browser reserves before the file arrives.
   */
  width?: number;
  /** Intrinsic height of the image in pixels, the `img`'s `height` attribute */
  height?: number;
  /**
   * When the browser fetches the image. "lazy" for every slide after the
   * first and "eager" for the first, so the opening slide paints with the
   * page, unless set here.
   */
  loading?: "eager" | "lazy";
  /** How the browser decodes the image; the browser decides when unset */
  decoding?: "sync" | "async" | "auto";
  /** Visible label. When set, it is the slide's accessible name. */
  title?: string;
  description?: string;
  buttonText?: string;
  buttonUrl?: string;
  /** Custom content, replaces the image and text */
  content?: HTMLElement | string;
  /**
   * Layout width of this item in px, on an uncontained carousel. Other
   * layouts keep the carousel's `itemWidth`. Omitted items use that width.
   */
  itemWidth?: number;
  /** Disables the carousel item (`aria-disabled="true"`). */
  disabled?: boolean;
  /** Optional persistent item outline (`with-outline`). */
  outlined?: boolean;
}

/**
 * The base options every component takes (`parent`, `id`, `style`, `data`,
 * `tabIndex`, the ARIA options) reach the carousel's root at runtime; the
 * type says so. `class` stays what it was here, a string: the base config's
 * list form would change the type a consumer reads, which waits for the next
 * major version.
 */
export interface CarouselConfig extends Omit<BaseComponentConfig, "class"> {
  /** Additional CSS classes for the carousel's root. */
  class?: string;
  /** Layout, "multi-browse" by default */
  variant?: CarouselVariant;
  slides?: CarouselSlide[];
  /**
   * Width of a large item in px. Multi-browse and uncontained layouts
   * treat it as the preferred width, hero layouts as a maximum (the
   * container width by default).
   */
  itemWidth?: number;
  /** Space between items, 8 by default (16 for full-screen) */
  gap?: number;
  /**
   * Space in px between the container edges and the items. The default is
   * 16 at both edges, 16 at the start only for uncontained, and 0 for full-screen.
   */
  padding?: number;
  /** Corner radius of the items, 28 by default */
  cornerRadius?: number;
  /** Snap to items after scrolling; on by default except for uncontained layouts */
  snap?: boolean;
  /**
   * Scroll horizontal carousels with a vertical mouse wheel; false by default.
   * Normalized deltas accumulate per gesture and glide to directional snap points.
   * One notch advances at least one item; momentum can pass several whole items.
   * At either edge the page scrolls.
   * Zoom stays the browser's. Horizontal trackpad gestures and vertical
   * layouts are followed with or without it.
   */
  wheel?: boolean;
  initialSlide?: number;
  minSmallItemWidth?: number;
  maxSmallItemWidth?: number;
  /** Accessible name of the carousel, "Carousel" by default */
  ariaLabel?: string;
  prefix?: string;
  /**
   * Accepted and ignored. The carousel moves its slides itself and keeps only
   * those near the position in the page: `slides.getElements()` returns the
   * mounted slides, in order, and an element in `content` keeps its identity
   * while its slide leaves the page and comes back, for the last 24 slides that
   * left. The text of a slide out of the page is not in the document: find in
   * page, printing and a screen reader's browsing reach the mounted slides
   * alone, and a page that needs all of them has its own list. A slide's
   * accessible name says its place and the total ("Alpha, 3 of 40"). The
   * scroller has no scroll position and fires no scroll events: `change` tells
   * where the carousel is.
   *
   * @deprecated The carousel always uses its own engine. It keeps working throughout 3.x.
   */
  engine?: CarouselEngineFactory;
  /**
   * The strip has no ends: the first slide follows the last, in both
   * directions. Off by default. No slide shows twice: with too few to fill the
   * strip, it keeps its ends. With `wheel`, the vertical wheel stays with the
   * carousel, which has no end to give it back at.
   */
  loop?: boolean;
}

/** The component an engine is given: its root, its class names and its events. */
export type CarouselEngineHost = ElementComponent & EventComponent;

/** What an engine adds to the component. */
export interface CarouselEngineComponent extends LifecycleComponent {
  element: HTMLElement;
  slides: SlidesAPI;
  getCurrentSlide: () => number;
  getVariant: () => CarouselVariant;
  next: () => void;
  prev: () => void;
  goTo: (index: number) => void;
  setWheel: (on: boolean) => void;
}

/** Builds the slides and moves them: the carousel's engine. */
export type CarouselEngine = (config: CarouselConfig) => (component: CarouselEngineHost) => CarouselEngineHost & CarouselEngineComponent;

/**
 * The type of next.8's `engine` option.
 *
 * @deprecated The carousel always uses its own engine. It keeps working throughout 3.x.
 */
export type CarouselEngineFactory = CarouselEngine;

/**
 * Registers CarouselConfig with the global defaults map, so
 * `setComponentDefaults("carousel", ...)` is typed without core importing
 * anything from this component.
 */
declare module "../../core/config/global" {
  interface ComponentConfigMap {
    carousel?: Partial<CarouselConfig>;
  }
}

export interface CarouselComponent {
  element: HTMLElement;
  slides: SlidesAPI;
  lifecycle: { destroy: () => void };
  getClass: (name: string) => string;

  next: () => CarouselComponent;
  prev: () => CarouselComponent;
  goTo: (index: number) => CarouselComponent;
  getCurrentSlide: () => number;
  /** Reads the current model value without changing selection. */
  getValue: () => number;
  getVariant: () => CarouselVariant;
  /** Enable or disable vertical mouse wheel scrolling in place. */
  setWheel: (on: boolean) => CarouselComponent;

  addSlide: (slide: CarouselSlide, index?: number) => CarouselComponent;
  /**
   * Adds several slides at once, at `index` or at the end: the collection is
   * relabelled and laid out once, where `addSlide` does both for each slide.
   */
  addSlides: (slides: CarouselSlide[], index?: number) => CarouselComponent;
  removeSlide: (index: number) => CarouselComponent;

  destroy: () => void;
  on: <K extends keyof CarouselEvents>(event: K, handler: CarouselEvents[K]) => CarouselComponent;
  off: <K extends keyof CarouselEvents>(event: K, handler: CarouselEvents[K]) => CarouselComponent;
  addClass: (...classes: string[]) => CarouselComponent;
}

export interface SlidesAPI {
  addSlide: (slide: CarouselSlide, index?: number) => SlidesAPI;
  addSlides: (slides: CarouselSlide[], index?: number) => SlidesAPI;
  removeSlide: (index: number) => SlidesAPI;
  updateSlide: (index: number, slide: CarouselSlide) => SlidesAPI;
  getSlide: (index: number) => CarouselSlide | null;
  getCount: () => number;
  getElements: () => HTMLElement[];
}
