import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withVariant } from "../../core/compose/features/variant.js";
import { withSize } from "../../core/compose/features/size.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { withButtons } from "./features/buttons.js";
import { withMenu } from "./features/menu.js";
import { withAPI } from "./api.js";
import { createBaseConfig, getElementConfig } from "./config.js";
const createSplitButton = (config = {}) => {
    const baseConfig = createBaseConfig(config);
    try {
        return pipe(createBase, withEvents(), withElement(getElementConfig(baseConfig)), withVariant(baseConfig), withSize(baseConfig), withButtons(baseConfig), withMenu(baseConfig), withLifecycle(), (comp) => withAPI({
            config: baseConfig,
            lifecycle: { destroy: comp.lifecycle?.destroy || (() => { }) },
        })(comp))(baseConfig);
    }
    catch (error) {
        console.error("Split button creation error:", error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to create split button: ${error instanceof Error ? error.message : String(error)}`);
    }
};
export default createSplitButton;
