import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withAPI } from "./api.js";
import { createBaseConfig, getElementConfig } from "./config.js";
import { windowed } from "./engine/windowed.js";
export const buildCarousel = (config, initial) => {
    const baseConfig = createBaseConfig(config);
    const elementConfig = getElementConfig(baseConfig);
    if (initial?.size !== undefined)
        elementConfig.forwardEvents = {};
    return pipe(createBase, withEvents(), withElement(elementConfig), windowed(baseConfig, initial), withAPI())(baseConfig);
};
export const createCarousel = (config = {}) => buildCarousel(config);
export default createCarousel;
