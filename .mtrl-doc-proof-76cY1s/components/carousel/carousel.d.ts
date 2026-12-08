import { CarouselConfig, CarouselComponent } from "./types.js";
import { type InitialCarouselRender } from "./engine/windowed.js";
/** The element can provide a server preview or the nodes from a parsed preview. */
export declare const buildCarousel: (config: CarouselConfig, initial?: InitialCarouselRender) => CarouselComponent;
/** Creates a Material 3 carousel. */
export declare const createCarousel: (config?: CarouselConfig) => CarouselComponent;
export default createCarousel;
