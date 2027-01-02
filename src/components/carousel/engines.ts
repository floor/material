// src/components/carousel/engines.ts
//
// next.8's registry of engines for `<m-carousel engine="name">`. The carousel
// always moves its slides itself: a name changes nothing.

import type { CarouselEngineFactory } from "./types";

/**
 * Accepted and ignored: `<m-carousel>` always moves its slides itself, and an
 * `engine` attribute changes nothing.
 *
 * @deprecated The carousel always uses its own engine. It keeps working throughout 3.x.
 */
export const registerCarouselEngine = (_name: string, _engine: CarouselEngineFactory): void => {};
