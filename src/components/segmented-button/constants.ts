// src/components/segmented-button/constants.ts

/**
 * Selection modes for segmented buttons
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const SEGMENTED_BUTTON_MODES = {
  /** Only one segment can be selected at a time */
  SINGLE: "single",
  /** Multiple segments can be selected */
  MULTI: "multi",
} as const;

/**
 * Density levels for segmented buttons. Density lowers the height only, 4dp
 * a step: 40dp, 36dp, 32dp.
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const SEGMENTED_BUTTON_DENSITY = {
  /** 40dp */
  DEFAULT: "default",
  /** 36dp */
  COMFORTABLE: "comfortable",
  /** 32dp */
  COMPACT: "compact",
} as const;

/**
 * Segmented button events
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const SEGMENTED_BUTTON_EVENTS = {
  /** Fired when a click changes the selection */
  CHANGE: "change",
} as const;

/**
 * Default configuration values
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const SEGMENTED_BUTTON_DEFAULTS = {
  /** Default selection mode */
  MODE: SEGMENTED_BUTTON_MODES.SINGLE,
  /** Default density level */
  DENSITY: SEGMENTED_BUTTON_DENSITY.DEFAULT,
  /** Whether ripple effect is enabled by default */
  RIPPLE: true,
  /** How long, in milliseconds, a released wave lingers */
  RIPPLE_DURATION: 300,
} as const;

/**
 * The checkmark a selected segment shows (Material Symbols "check", filled)
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const DEFAULT_CHECKMARK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`;

/**
 * Segmented button icons
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const SEGMENTED_BUTTON_ICONS = {
  /** Default checkmark icon (filled) */
  CHECKMARK: DEFAULT_CHECKMARK_ICON,
} as const;

/**
 * CSS classes for segmented button elements, without the prefix
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export const SEGMENTED_BUTTON_CLASSES = {
  /** Container element */
  CONTAINER: "segmented-button",
  /** Individual segment, a native button */
  SEGMENT: "segmented-button__segment",
  /** Also on each segment: names it as the button */
  BUTTON: "segmented-button__button",
  /** Selected segment */
  SELECTED: "segmented-button__segment--selected",
  /** The segment's content: icon or checkmark, and label */
  CONTENT: "segmented-button__content",
  /** The segment's icon */
  ICON: "segmented-button__icon",
  /** The segment's label */
  TEXT: "segmented-button__text",
  /** Checkmark before the label of a selected text-only segment */
  CHECKMARK: "segmented-button__checkmark",
  /** Whole group disabled */
  DISABLED: "segmented-button--disabled",
  /** Comfortable density */
  COMFORTABLE_DENSITY: "segmented-button--density-comfortable",
  /** Compact density */
  COMPACT_DENSITY: "segmented-button--density-compact",
} as const;
