// src/components/carousel/engines.ts
//
// The engines an `engine` attribute can name. The element cannot import one
// itself: every page with a carousel would carry it.

import type { CarouselEngineFactory } from "./types";

const engines = new Map<string, CarouselEngineFactory>();
const warned = new Set<string>();

/**
 * Makes an engine available to `<m-carousel engine="name">`. Call it before the
 * markup upgrades: an element that is built earlier scrolls natively, and stays so.
 */
export const registerCarouselEngine = (name: string, engine: CarouselEngineFactory): void => {
  engines.set(name, engine);
};

let changed = false;
/** An `engine` attribute has changed on a carousel that is built: it says so, once. */
export const warnEngineChange = (): void => {
  if (changed) return;
  changed = true;
  console.warn("<m-carousel>: engine is read when the carousel is built. A change after that has no effect.");
};

/** The engine of a name; none, with one warning, for a name that is not registered. */
export const carouselEngine = (name: string): CarouselEngineFactory | undefined => {
  const engine = engines.get(name);
  if (!engine && name !== "native" && !warned.has(name)) {
    warned.add(name);
    console.warn(`<m-carousel engine="${name}">: no engine is registered under this name. The carousel scrolls natively. See registerCarouselEngine.`);
  }
  return engine;
};
