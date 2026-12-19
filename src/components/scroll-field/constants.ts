// src/components/scroll-field/constants.ts

import { PREFIX } from "../../core/config";
export const SCROLL_FIELD_DEFAULTS = {
  get PREFIX() { return PREFIX; },
  LOOP: false,
  SIZE: "auto" as const,
  SIZING: "hug" as const,
  MODE: "scroll" as const,
  /** Number of virtualised rows: centre + 2 rows on each side. */
  VISIBLE_ROWS: 5,
  /** CSS default item height (52px) plus the item gap (16px), before layout can measure it. */
  DEFAULT_PITCH: 68,
} as const;

export const SCROLL_FIELD_EVENTS = {
  INPUT: "input",
  CHANGE: "change",
  MODE: "mode",
} as const;
