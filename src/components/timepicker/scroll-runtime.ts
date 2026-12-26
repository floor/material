// src/components/timepicker/scroll-runtime.ts
//
// The scroll-mode runtime, loaded on the first render in scroll mode: the
// scroll field and its value list builder. Dial and input pickers never reach
// this module, so their first load does not carry scroll-field or core/scroll.
import { createScrollField } from "../scroll-field";
import { scrollValues } from "./scroll";

export { createScrollField, scrollValues };
