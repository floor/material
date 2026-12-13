// src/components/carousel/windowed-engine.ts
//
// 3.17.0-next.8's opt-in entry. The carousel always moves its slides with this
// engine: what the entry exports is accepted and changes nothing.

import type { CarouselEngineFactory } from "./types";
import { windowed } from "./engine/windowed";

export type { CarouselEngineFactory } from "./types";
export { registerCarouselEngine } from "./engines";

/**
 * The engine every carousel uses. Passing it as `engine` changes nothing.
 *
 * @deprecated `createCarousel` and `<m-carousel>` always use it. Removal in 4.0.
 */
export const windowedEngine: CarouselEngineFactory = windowed;
