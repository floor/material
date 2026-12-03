// src/components/carousel/carousel.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withAPI } from "./api";
import { CarouselConfig, CarouselComponent } from "./types";
import { createBaseConfig, getElementConfig } from "./config";
import { windowed } from "./engine/windowed";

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
export const createCarousel = (config: CarouselConfig = {}): CarouselComponent => {
  const baseConfig = createBaseConfig(config);
  return pipe(
    createBase,
    withEvents(),
    withElement(getElementConfig(baseConfig)),
    windowed(baseConfig),
    withAPI(),
  )(baseConfig);
};

export default createCarousel;
