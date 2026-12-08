import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withIcon } from "../../core/compose/features/icon.js";
import { withVariant } from "../../core/compose/features/variant.js";
import { withSize } from "../../core/compose/features/size.js";
import { withRipple } from "../../core/compose/features/ripple.js";
import { withDisabled } from "../../core/compose/features/disabled.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { withToggle } from "./features/toggle.js";
import { bindTooltip } from "./features/tooltip.js";
import { withAPI } from "./api.js";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config.js";
const createIconButton = (config) => {
    const baseConfig = createBaseConfig(config);
    try {
        const iconButton = pipe(createBase, withEvents(), withElement(getElementConfig(baseConfig)), withVariant(baseConfig), withSize(baseConfig), withIcon(baseConfig), withDisabled(baseConfig), withToggle(baseConfig), withRipple(baseConfig), withLifecycle(), (component) => {
            if (baseConfig.width && baseConfig.width !== 'default' && component.element) {
                const className = `${baseConfig.prefix}-${baseConfig.componentName}--${baseConfig.width}`;
                component.element.classList.add(className);
            }
            return component;
        }, (comp) => withAPI(getApiConfig(comp), baseConfig.tooltip === true ? bindTooltip(comp) : undefined)(comp))(baseConfig);
        return iconButton;
    }
    catch (error) {
        console.error('IconButton creation error:', error);
        throw new Error(`Failed to create icon button: ${error.message}`);
    }
};
export default createIconButton;
