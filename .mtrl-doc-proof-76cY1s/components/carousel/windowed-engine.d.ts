import type { CarouselEngineFactory } from "./types.js";
export type { CarouselEngineFactory } from "./types.js";
export { registerCarouselEngine } from "./engines.js";
/**
 * The engine every carousel uses.
 * @deprecated `createCarousel` and `<m-carousel>` always use it. Removal in 4.0.
 */
export declare const windowedEngine: CarouselEngineFactory;
