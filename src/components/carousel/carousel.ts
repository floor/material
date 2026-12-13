// src/components/carousel/carousel.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withAPI } from "./api";
import { CarouselConfig, CarouselComponent } from "./types";
import { createBaseConfig, getElementConfig } from "./config";
import { windowed, type InitialCarouselRender } from "./engine/windowed";

/** The element can provide a server preview or the nodes from a parsed preview. */
export const buildCarousel = (config: CarouselConfig, initial?: InitialCarouselRender): CarouselComponent => {
  const baseConfig = createBaseConfig(config);
  const elementConfig = getElementConfig(baseConfig);
  if (initial?.size !== undefined) elementConfig.forwardEvents = {};
  return pipe(
    createBase,
    withEvents(),
    withElement(elementConfig),
    windowed(baseConfig, initial),
    withAPI(),
  )(baseConfig);
};

/**
 * Creates a Material 3 carousel.
 *
 * Items are laid out by a keyline strategy per layout (multi-browse,
 * uncontained, hero, centred hero, full-screen); they change size as they
 * move through the layout and snap into place. The carousel moves them
 * itself and keeps only those near its position in the page.
 *
 * @example
 * ```ts
 * const carousel = createCarousel({
 *   variant: 'hero',
 *   itemWidth: 360,
 *   slides: [
 *     { image: 'a.jpg', title: 'Alpha' },
 *     { image: 'b.jpg', title: 'Beta' },
 *   ],
 * });
 * carousel.on('change', ({ value }) => console.log(value));
 * ```
 *
 * @category Components
 */
export const createCarousel = (config: CarouselConfig = {}): CarouselComponent => buildCarousel(config);

export default createCarousel;
