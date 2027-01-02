// src/components/timepicker/constants.ts

import { PREFIX } from "../../core/config";
/**
 * Time picker display types
 * @category Components
 */
export const TIMEPICKER_TYPES = {
  /** Clock dial-based time picker */
  DIAL: 'dial',
  /** Text input-based time picker */
  INPUT: 'input',
  /** Scroll fields that snap to a value (M3 Expressive) */
  SCROLL: 'scroll'
} as const;

/**
 * Time picker orientations
 * @category Components
 */
export const TIMEPICKER_ORIENTATIONS = {
  /** Vertical layout (default on mobile) */
  VERTICAL: 'vertical',
  /** Horizontal layout */
  HORIZONTAL: 'horizontal'
} as const;

/**
 * Time formats
 * @category Components
 */
export const TIMEPICKER_FORMATS = {
  /** 12-hour format with AM/PM */
  AMPM: '12h',
  /** 24-hour format */
  MILITARY: '24h'
} as const;

/**
 * Time periods for 12-hour format
 * @category Components
 */
export const TIMEPICKER_PERIODS = {
  /** Morning */
  AM: 'AM',
  /** Afternoon/Evening */
  PM: 'PM'
} as const;

/**
 * Time picker event types
 * @category Components
 */
export const TIMEPICKER_EVENTS = {
  /** Fired when the committed time changes: on OK, or setValue */
  CHANGE: 'change',
  /** Fired as the dial, fields or AM/PM change the draft, while open */
  INPUT: 'input',
  /** Fired when time picker opens */
  OPEN: 'open',
  /** Fired when time picker closes */
  CLOSE: 'close',
  /** Fired when time is confirmed */
  CONFIRM: 'confirm',
  /** Fired when time picker is canceled */
  CANCEL: 'cancel'
} as const;


/**
 * Time constants used for generating clock numbers and validation
 * @category Components
 */
export const TIMEPICKER_VALUES = {
  /** Hours for 12-hour format (1-12) */
  HOURS_12: Array.from({ length: 12 }, (_, i) => (i === 0 ? 12 : i)),
  /** Hours for 24-hour format (0-23) */
  HOURS_24: Array.from({ length: 24 }, (_, i) => i),
  /** Minutes (0-59) */
  MINUTES: Array.from({ length: 60 }, (_, i) => i),
  /** Seconds (0-59) */
  SECONDS: Array.from({ length: 60 }, (_, i) => i)
} as const;


/**
 * Element class selectors for time picker components
 * @category Components
 */
export const TIMEPICKER_SELECTORS = {
  /** Main container selector */
  get CONTAINER() { return `.${PREFIX}-time-picker`; },
  /** Dialog container selector */
  get DIALOG() { return `.${PREFIX}-time-picker__dialog`; },
  /** Title element selector */
  get TITLE() { return `.${PREFIX}-time-picker__title`; },
  /** Content container selector */
  get CONTENT() { return `.${PREFIX}-time-picker__content`; },
  /** Clock dial container selector */
  get DIAL() { return `.${PREFIX}-time-picker__dial`; },
  /** Clock dial face selector */
  get DIAL_FACE() { return `.${PREFIX}-time-picker__dial-face`; },
  /** Clock centre dot selector */
  get DIAL_CENTER() { return `.${PREFIX}-time-picker__dial-centre`; },
  /** Clock numbers container selector */
  get DIAL_NUMBERS() { return `.${PREFIX}-time-picker__dial-numbers`; },
  /** Individual number element selector */
  get DIAL_NUMBER() { return `.${PREFIX}-time-picker__dial-number`; },
  /** Input container selector */
  get INPUT_CONTAINER() { return `.${PREFIX}-time-picker__input-container`; },
  /** Hours input selector */
  get HOURS_INPUT() { return `.${PREFIX}-time-picker__hours`; },
  /** Minutes input selector */
  get MINUTES_INPUT() { return `.${PREFIX}-time-picker__minutes`; },
  /** Seconds input selector */
  get SECONDS_INPUT() { return `.${PREFIX}-time-picker__seconds`; },
  /** Time separator selector */
  get SEPARATOR() { return `.${PREFIX}-time-picker__separator`; },
  /** AM/PM selector container */
  get PERIOD_CONTAINER() { return `.${PREFIX}-time-picker__period`; },
  /** AM button selector */
  get PERIOD_AM() { return `.${PREFIX}-time-picker__period-am`; },
  /** PM button selector */
  get PERIOD_PM() { return `.${PREFIX}-time-picker__period-pm`; },
  /** Actions container selector */
  get ACTIONS() { return `.${PREFIX}-time-picker__actions`; },
  /** Toggle type button selector */
  get TOGGLE_TYPE_BUTTON() { return `.${PREFIX}-time-picker__toggle-type`; },
  /** Cancel button selector */
  get CANCEL_BUTTON() { return `.${PREFIX}-time-picker__cancel`; },
  /** Confirm button selector */
  get CONFIRM_BUTTON() { return `.${PREFIX}-time-picker__confirm`; }
} as const;

/**
 * Default icons for the time picker
 * @category Components
 */
export const TIMEPICKER_ICONS = {
  /** Default clock icon */
  CLOCK: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="10"></circle>
    <polyline points="12 6 12 12 16 14"></polyline>
  </svg>`,
  
  /** Default keyboard icon */
  KEYBOARD: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <rect x="2" y="4" width="20" height="16" rx="2" ry="2"></rect>
    <line x1="6" y1="8" x2="6" y2="8"></line>
    <line x1="10" y1="8" x2="10" y2="8"></line>
    <line x1="14" y1="8" x2="14" y2="8"></line>
    <line x1="18" y1="8" x2="18" y2="8"></line>
    <line x1="6" y1="12" x2="6" y2="12"></line>
    <line x1="10" y1="12" x2="10" y2="12"></line>
    <line x1="14" y1="12" x2="14" y2="12"></line>
    <line x1="18" y1="12" x2="18" y2="12"></line>
    <line x1="6" y1="16" x2="18" y2="16"></line>
  </svg>`,

  /** Default icon back to the scroll fields */
  SCROLL: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <polyline points="8 7 12 3 16 7"></polyline>
    <line x1="6" y1="12" x2="18" y2="12"></line>
    <polyline points="8 17 12 21 16 17"></polyline>
  </svg>`
} as const;

/**
 * Default configuration values for the time picker
 * @category Components
 */
export const TIMEPICKER_DEFAULTS = {
  /** Default picker type */
  TYPE: TIMEPICKER_TYPES.DIAL,
  /** Default time format */
  FORMAT: TIMEPICKER_FORMATS.AMPM,
  /** Default orientation */
  ORIENTATION: TIMEPICKER_ORIENTATIONS.VERTICAL,
  /** Whether to show seconds selector */
  SHOW_SECONDS: false,
  /** Step interval for minute selection */
  MINUTE_STEP: 1,
  /** Step interval for second selection */
  SECOND_STEP: 1,
  /** Default cancel button text */
  CANCEL_TEXT: 'Cancel',
  /** Default confirm button text */
  CONFIRM_TEXT: 'OK',
  /** Default hour field label */
  HOUR_LABEL: 'Hour',
  /** Default minute field label */
  MINUTE_LABEL: 'Minute',
  /** Default second field label */
  SECOND_LABEL: 'Second',
  /** Default AM option text */
  AM_TEXT: 'AM',
  /** Default PM option text */
  PM_TEXT: 'PM',
  /** Whether picker is initially open: the default of the `open` option */
  OPEN: false,
  /** Default clock icon */
  CLOCK_ICON: TIMEPICKER_ICONS.CLOCK,
  /** Default keyboard icon */
  KEYBOARD_ICON: TIMEPICKER_ICONS.KEYBOARD,
  /** Default icon back to the scroll fields */
  SCROLL_ICON: TIMEPICKER_ICONS.SCROLL
} as const;
