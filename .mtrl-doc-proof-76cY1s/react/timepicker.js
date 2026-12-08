"use client";
import "material/elements/css/progress";
import "material/elements/css/button";
import "material/elements/css/icon-button";
import "material/elements/css/timepicker";
import { timepickerElement, defineTimepicker } from "../elements/timepicker.js";
import { createComponent } from "./create.js";
export const Timepicker = /*#__PURE__*/ createComponent(timepickerElement.spec, defineTimepicker, "Timepicker");
