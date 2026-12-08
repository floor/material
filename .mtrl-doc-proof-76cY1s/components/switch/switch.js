import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withTextLabel } from "../../core/compose/features/textlabel.js";
import { withDisabled } from "../../core/compose/features/disabled.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { withInput } from "../../core/compose/features/input.js";
import { withCheckable } from "../../core/compose/features/checkable.js";
import { withAPI } from "./api.js";
import { withSupportingText, withTrack } from "./features.js";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config.js";
const createSwitch = (config = {}) => {
    const baseConfig = createBaseConfig(config);
    try {
        const switchComponent = pipe(createBase, withEvents(), withElement(getElementConfig(baseConfig)), withInput(baseConfig), withTextLabel(baseConfig), withTrack(baseConfig), withSupportingText(baseConfig), withCheckable(baseConfig), withDisabled(baseConfig), withLifecycle(), (comp) => withAPI(getApiConfig(comp))(comp))(baseConfig);
        const host = switchComponent;
        for (const type of ["focus", "blur"]) {
            host.input?.addEventListener(type, (event) => host.emit?.(type, event));
        }
        return switchComponent;
    }
    catch (error) {
        console.error("Switch creation error:", error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to create switch: ${error instanceof Error ? error.message : String(error)}`);
    }
};
export default createSwitch;
