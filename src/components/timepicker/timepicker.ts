// src/components/timepicker/timePicker.ts

import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import {
  TimePickerConfig,
  TimePickerComponent,
  TimeValue,
  TIME_PERIOD,
} from "./types";
import { createBaseConfig, getContainerConfig, getApiConfig } from "./config";
import { createTimePickerAPI } from "./api";
import { parseTime, formatFormValue } from "./utils";
import { createFormValue } from "../../core/dom/form-value";

/**
 * Creates a new TimePicker component
 * @param {TimePickerConfig} config - TimePicker configuration object
 * @returns {TimePickerComponent} TimePicker component instance
 */
let pickers = 0;

export const buildTimePicker = (
  config: TimePickerConfig = {},
  host?: { empty: boolean }
): TimePickerComponent => {
  const baseConfig = createBaseConfig(config);

  try {
    // Create base component with container element
    const baseComponent = pipe(
      createBase,
      withEvents(),
      withElement(getContainerConfig(baseConfig)),
      withLifecycle()
    )(baseConfig);

    // A native modal dialog: showModal() puts it in the top layer with
    // its ::backdrop scrim, makes the page inert and keeps focus inside, and its
    // cancel event is this picker's Escape. It was a portaled div with an inline
    // backdrop, no focus handling, and a document-wide Escape. `modalElement`
    // stays in the API and is the same element.
    baseConfig.titleId = `${baseConfig.prefix}-time-picker-${++pickers}__title`;
    // Inline, the same content is a group in the page.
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

    // In the component's own element unless a container is given, as the
    // other modals are: it was portaled to document.body, out of the
    // component's tree and any shadow root the component is in.
    const container =
      baseConfig.inline ? baseComponent.element : typeof baseConfig.container === "string"
        ? document.querySelector(baseConfig.container) || baseComponent.element
        : baseConfig.container || baseComponent.element;

    container.appendChild(modalElement);

    // Parse initial time value
    let timeValue: TimeValue;
    if (baseConfig.value) {
      timeValue = parseTime(baseConfig.value, baseConfig.format);
    } else {
      // Default to current time
      const now = new Date();
      timeValue = {
        hours: now.getHours(),
        minutes: now.getMinutes(),
        seconds: baseConfig.showSeconds ? now.getSeconds() : 0,
        period: now.getHours() >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM,
      };
    }

    // A time picker renders no form control of its own, so without this it
    // submits nothing. It lives on the component's own element rather than in
    // the dialog, which is portaled to the body and outside any form. Always
    // 24-hour, whatever the picker displays.
    const formValue = createFormValue(
      baseComponent.element,
      baseConfig.name,
      formatFormValue(timeValue, baseConfig.showSeconds === true)
    );

    // Create time picker API
    const timePicker = createTimePickerAPI(
      baseComponent,
      modalElement,
      dialogElement,
      timeValue,
      baseConfig,
      getApiConfig(baseComponent),
      formValue,
      host
    );

    // Open when the factory returns, as every overlay's `open` option: the
    // state and `open` now, the surface a task later, where the caller has
    // put the picker by then
    if (baseConfig.open && !baseConfig.inline) (timePicker.open as (later?: boolean) => unknown)(true);

    return timePicker;
  } catch (error) {
    console.error("TimePicker creation error:", error);
    throw new Error(
      `Failed to create time picker: ${(error as Error).message}`
    );
  }
};

const createTimePicker: (config?: TimePickerConfig) => TimePickerComponent = buildTimePicker;
export default createTimePicker;
