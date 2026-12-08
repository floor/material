import type { CarouselEngineFactory } from "./types.js";
/**
 * Accepted and ignored: `<m-carousel>` always moves its slides itself, and an `engine` attribute changes nothing.
 * @deprecated The carousel always uses its own engine. Removal in 4.0.
 */
export declare const registerCarouselEngine: (_name: string, _engine: CarouselEngineFactory) => void;
