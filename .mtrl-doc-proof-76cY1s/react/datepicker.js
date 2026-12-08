"use client";
import "material/elements/css/progress";
import "material/elements/css/button";
import "material/elements/css/icon-button";
import "material/elements/css/datepicker";
import { datepickerElement, defineDatepicker } from "../elements/datepicker.js";
import { createComponent } from "./create.js";
export const Datepicker = /*#__PURE__*/ createComponent(datepickerElement.spec, defineDatepicker, "Datepicker");
