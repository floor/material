import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withIcon } from "../../core/compose/features/icon.js";
import { withVariant } from "../../core/compose/features/variant.js";
import { withRipple } from "../../core/compose/features/ripple.js";
import { withDisabled } from "../../core/compose/features/disabled.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { withAPI } from "./api.js";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config.js";
const createFab = (config) => {
    const fabConfig = createBaseConfig(config);
    try {
        const fab = pipe(createBase, withEvents(), withElement(getElementConfig(fabConfig)), withVariant(fabConfig), withIcon(fabConfig), withDisabled(fabConfig), withRipple(fabConfig), withLifecycle(), comp => withAPI(getApiConfig(comp))(comp))(fabConfig);
        return fab;
    }
    catch (error) {
        console.error('FAB creation error:', error);
        throw new Error(`Failed to create FAB: ${error.message}`);
    }
};
export default createFab;
