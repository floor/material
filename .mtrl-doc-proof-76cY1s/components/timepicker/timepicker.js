import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { TIME_PERIOD, } from "./types.js";
import { createBaseConfig, getContainerConfig, getApiConfig } from "./config.js";
import { createTimePickerAPI } from "./api.js";
import { parseTime, formatFormValue } from "./utils.js";
import { createFormValue } from "../../core/dom/form-value.js";
let pickers = 0;
const createTimePicker = (config = {}) => {
    const baseConfig = createBaseConfig(config);
    try {
        const baseComponent = pipe(createBase, withEvents(), withElement(getContainerConfig(baseConfig)), withLifecycle())(baseConfig);
        baseConfig.titleId = `${baseConfig.prefix}-time-picker-${++pickers}__title`;
        const surface = baseConfig.inline ? "inline" : "dialog";
        const dialogElement = document.createElement(baseConfig.inline ? "div" : "dialog");
        dialogElement.className = [
            `${baseConfig.prefix}-time-picker__${surface}`,
            `${baseConfig.prefix}-time-picker__dialog--${baseConfig.type}`,
            `${baseConfig.prefix}-time-picker__dialog--${baseConfig.orientation}`,
            `${baseConfig.prefix}-time-picker__dialog--${baseConfig.format}`,
        ].join(" ");
        if (baseConfig.inline) {
            dialogElement.setAttribute("role", "group");
            baseComponent.element.classList.add(`${baseConfig.prefix}-time-picker--inline`);
        }
        dialogElement.toggleAttribute("data-default-dial-spring", baseConfig.dialSpring === "default-spatial");
        dialogElement.toggleAttribute("data-fast-dial-spring", baseConfig.dialSpring === "fast-spatial");
        const modalElement = dialogElement;
        const container = baseConfig.inline ? baseComponent.element : typeof baseConfig.container === "string"
            ? document.querySelector(baseConfig.container) || baseComponent.element
            : baseConfig.container || baseComponent.element;
        container.appendChild(modalElement);
        let timeValue;
        if (baseConfig.value) {
            timeValue = parseTime(baseConfig.value, baseConfig.format);
        }
        else {
            const now = new Date();
            timeValue = {
                hours: now.getHours(),
                minutes: now.getMinutes(),
                seconds: baseConfig.showSeconds ? now.getSeconds() : 0,
                period: now.getHours() >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM,
            };
        }
        const formValue = createFormValue(baseComponent.element, baseConfig.name, formatFormValue(timeValue, baseConfig.showSeconds === true));
        const timePicker = createTimePickerAPI(baseComponent, modalElement, dialogElement, timeValue, baseConfig, getApiConfig(baseComponent), formValue);
        if (baseConfig.open && !baseConfig.inline)
            timePicker.open(true);
        return timePicker;
    }
    catch (error) {
        console.error("TimePicker creation error:", error);
        throw new Error(`Failed to create time picker: ${error.message}`);
    }
};
export default createTimePicker;
