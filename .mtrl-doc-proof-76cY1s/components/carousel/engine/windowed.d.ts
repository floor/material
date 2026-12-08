import type { CarouselConfig, CarouselEngine } from "../types.js";
export type InitialCarouselRender = {
    authoredSize?: number;
} & ({
    size: number;
    elements?: never;
    style?: never;
} | {
    elements: readonly HTMLElement[];
    style?: HTMLStyleElement;
    size?: never;
});
/** Moves a carousel's slides itself, with only those near the position in the page. */
export declare const windowed: (config: CarouselConfig, initial?: InitialCarouselRender) => ReturnType<CarouselEngine>;
