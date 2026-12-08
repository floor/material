import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withText } from "../../core/compose/features/text.js";
import { withIcon } from "../../core/compose/features/icon.js";
import { withVariant } from "../../core/compose/features/variant.js";
import { withSize } from "../../core/compose/features/size.js";
import { withRipple } from "../../core/compose/features/ripple.js";
import { withDisabled } from "../../core/compose/features/disabled.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { withToggle } from "./features/toggle.js";
import { withAPI } from "./api.js";
import { createBaseConfig, getElementConfig } from "./config.js";
const identity = () => (component) => component;
export const composeButton = (config = {}, progress = identity, isolated = false) => {
    const baseConfig = createBaseConfig(config, isolated);
    return pipe(createBase, withEvents(), withElement(getElementConfig(baseConfig)), withVariant(baseConfig), withSize(baseConfig), withText(baseConfig), withIcon(baseConfig), withDisabled(baseConfig, true), withToggle(baseConfig), withRipple(baseConfig), withLifecycle(), progress(baseConfig), (component) => {
        if (baseConfig.shape && component.element) {
            const className = `${baseConfig.prefix}-${baseConfig.componentName}--${baseConfig.shape}`;
            component.element.classList.add(className);
        }
        return component;
    }, withAPI)(baseConfig);
};
