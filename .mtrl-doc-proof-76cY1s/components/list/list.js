import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { withVariant } from "../../core/compose/features/variant.js";
import { withRenderer, withSelection } from "./features/index.js";
import { withAPI } from "./api.js";
import { PREFIX } from "../../core/config.js";
import { compat } from "../../compat/hooks.js";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config.js";
import { LIST_TONES } from "./tone.js";
const createList = (config = {}) => {
    try {
        const baseConfig = createBaseConfig(config);
        const component = pipe(createBase, withEvents(), withElement(getElementConfig(baseConfig)), withVariant(baseConfig), withRenderer(baseConfig), withSelection(baseConfig), withLifecycle(), (comp) => withAPI(getApiConfig(comp, baseConfig))(comp))(baseConfig);
        if (baseConfig.rowSpacing === 'lines') {
            component.element.classList.add(`${PREFIX}-list--row-spacing-lines`);
        }
        if (baseConfig.tone === LIST_TONES.SURFACE_CONTAINER) {
            component.element.classList.add(`${PREFIX}-list--tone-surface-container`);
        }
        compat?.list(component.element, baseConfig.tone, baseConfig.rowSpacing);
        return component;
    }
    catch (error) {
        console.error("List creation error:", error);
        throw new Error(`Failed to create list: ${error.message}`);
    }
};
export default createList;
