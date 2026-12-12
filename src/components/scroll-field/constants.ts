// src/components/scroll-field/constants.ts

export const SCROLL_FIELD_PREFIX = "mtrl";
export const SCROLL_FIELD_NAME = "scroll-field";

export const SCROLL_FIELD_EVENTS = {
  INPUT: "input",
  CHANGE: "change",
} as const;

export const SCROLL_FIELD_SIZES = {
  SMALL: "small",
  MEDIUM: "medium",
  LARGE: "large",
  AUTO: "auto",
} as const;

export const SCROLL_FIELD_MODES = {
  SCROLL: "scroll",
  INPUT: "input",
} as const;

export const SCROLL_FIELD_DEFAULTS = {
  loop: false,
  size: "auto" as const,
  sizing: "hug" as const,
  mode: "scroll" as const,
  disabled: false,
  error: false as const,
};
