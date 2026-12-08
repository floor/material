import type { ForwardedEventPayload } from "../../core/dom/create.js";
import type { BaseComponentConfig } from "../../core/config/component.js";
import type { ElementComponent } from "../../core/compose/component.js";
import type { EventComponent } from "../../core/compose/features/events.js";
import type { LifecycleComponent } from "../../core/compose/features/lifecycle.js";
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
export type CarouselVariant = "multi-browse" | "uncontained" | "hero" | "hero-center" | "full-screen";
/** Content of one carousel item. */
export interface CarouselSlide {
    image?: string;
    /** Alternative text for the image; empty when the image is decorative. */
    alt?: string;
    /** Intrinsic width of the image in pixels, the `img`'s `width` attribute: the ratio the browser reserves before the file arrives. */
    width?: number;
    /** Intrinsic height of the image in pixels, the `img`'s `height` attribute */
    height?: number;
    /** When the browser fetches the image. */
    loading?: "eager" | "lazy";
    /** How the browser decodes the image; the browser decides when unset */
    decoding?: "sync" | "async" | "auto";
    /** Visible label. */
    title?: string;
    description?: string;
    buttonText?: string;
    buttonUrl?: string;
    /** Custom content, replaces the image and text */
    content?: HTMLElement | string;
}
/** The base options every component takes (`parent`, `id`, `style`, `data`, `tabIndex`, the ARIA options) reach the carousel's root at runtime; the type says so. */
export interface CarouselConfig extends Omit<BaseComponentConfig, "class"> {
    /** Additional CSS classes for the carousel's root. */
    class?: string;
    /** Layout, "multi-browse" by default */
    variant?: CarouselVariant;
    slides?: CarouselSlide[];
    /** Width of a large item in px. */
    itemWidth?: number;
    /** Space between items, 8 by default (16 for full-screen) */
    gap?: number;
    /** Space in px between the container edges and the items. */
    padding?: number;
    /** Corner radius of the items, 28 by default */
    cornerRadius?: number;
    /** Snap to items after scrolling; on by default except for uncontained layouts */
    snap?: boolean;
    /** Scroll horizontal carousels with a vertical mouse wheel; false by default. */
    wheel?: boolean;
    initialSlide?: number;
    minSmallItemWidth?: number;
    maxSmallItemWidth?: number;
    /** Accessible name of the carousel, "Carousel" by default */
    ariaLabel?: string;
    prefix?: string;
    /**
 * Accepted and ignored.
 * @deprecated The carousel always uses its own engine. Removal in 4.0.
 */
    engine?: CarouselEngineFactory;
    /** The strip has no ends: the first slide follows the last, in both directions. */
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
 * @deprecated The carousel always uses its own engine. Removal in 4.0.
 */
export type CarouselEngineFactory = CarouselEngine;
/** Registers CarouselConfig with the global defaults map, so `setComponentDefaults("carousel", ...)` is typed without core importing anything from this component. */
declare module "../../core/config/global" {
    interface ComponentConfigMap {
        carousel?: Partial<CarouselConfig>;
    }
}
export interface CarouselComponent {
    element: HTMLElement;
    slides: SlidesAPI;
    lifecycle: {
        destroy: () => void;
    };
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
    /** Adds several slides at once, at `index` or at the end: the collection is relabelled and laid out once, where `addSlide` does both for each slide. */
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
