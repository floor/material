// src/components/datepicker/types.ts
import type { ForwardedEventPayload } from "../../core/dom/create";
import type { NormalizedEvent } from "../../core/utils/mobile";

/** Value returned by the API, including complete ranges and empty selections. */
export type DatePickerValue = Date | [Date, Date] | null;

/**
 * The value as the selection mode shapes it: a range is a pair, a
 * single date a date; an unknown mode, either.
 */
export type DatePickerValueOf<M> = M extends "range" ? [Date, Date] | null : M extends "single" ? Date | null : DatePickerValue;

/** What setValue and `value` take: a date, a range as a pair, or as { start, end }. */
export type DatePickerInput = Date | string | [Date | string, Date | string] | { start: Date | string; end: Date | string };

/**
 * One shape whatever committed the value: a range's `value` is the
 * pair, and `rangeEndDate` its end, kept for compatibility (null otherwise).
 * The docked calendar sent the start as the value and the end apart.
 */
export interface DatePickerChangePayload<V = DatePickerValue> {
  value: V;
  rangeEndDate: Date | null;
  formattedValue: string;
  /**
   * The value as ISO 8601 text, the `value` of the `<m-datepicker>` element's
   * `change`: a date (`2026-09-10`), a `start/end` interval, or ""
   */
  iso: string;
}

/** Visibility events carry the committed value, including complete ranges. */
export interface DatePickerVisibilityPayload<V = DatePickerValue> {
  value: V;
}

/** Normalized touch-end event emitted by the interactive root. */
export type DatePickerTapPayload = NormalizedEvent;

/** Horizontal swipe emitted by the interactive root. */
export interface DatePickerSwipePayload {
  direction: "left" | "right";
  deltaX: number;
  deltaY: number;
}

/** A deferred calendar import failed. A later explicit open may try again. */
export interface DatePickerLoadErrorPayload {
  error: unknown;
}

/** Events emitted by the picker API, calendar selections and interactive root. */
export interface DatePickerEvents<V = DatePickerValue> {
  change: (payload: DatePickerChangePayload<V>) => void;
  open: (payload: DatePickerVisibilityPayload<V>) => void;
  close: (payload: DatePickerVisibilityPayload<V>) => void;
  loaderror: (payload: DatePickerLoadErrorPayload) => void;
  click: (payload: ForwardedEventPayload<MouseEvent, HTMLElement>) => void;
  keydown: (payload: ForwardedEventPayload<KeyboardEvent, HTMLElement>) => void;
  tap: (payload: DatePickerTapPayload) => void;
  swipe: (payload: DatePickerSwipePayload) => void;
}

/**
 * DatePicker variant types
 * @category Components
 */
export type DatePickerVariant = 'docked' | 'modal' | 'modal-input' | 'fullscreen';

/**
 * DatePicker view types
 * @category Components
 */
export type DatePickerView = 'day' | 'month' | 'year';

/**
 * DatePicker selection mode types
 * @category Components
 */
export type DatePickerSelectionMode = 'single' | 'range';

/**
 * Configuration interface for the DatePicker component
 * @category Components
 */
export interface DatePickerConfig {
  /** Name of the committed form input. */
  name?: string;
  /** 
   * DatePicker variant that determines display style
   * @default 'docked'
   */
  variant?: DatePickerVariant | string;
  
  /** 
   * Whether the datepicker is initially disabled
   * @default false
   */
  disabled?: boolean;
  
  /** 
   * Initial view to display (day, month, year)
   * @default 'day'
   */
  initialView?: DatePickerView | string;
  
  /** 
   * Selection mode for the datepicker (single or range)
   * @default 'single'
   */
  selectionMode?: DatePickerSelectionMode | string;
  
  /** 
   * Initial selected date(s)
   * Accepts a Date object, Date string, or two dates for range selection
   */
  value?: DatePickerInput;

  /** The value shows and cannot change: no typing, no calendar. */
  readOnly?: boolean;

  /** A date is required: on the input for forms, and checkValidity(). */
  required?: boolean;

  /** The supporting text under the field. Default: the date format. */
  supportingText?: string;
  
  /** 
   * Minimum selectable date
   */
  minDate?: Date | string;
  
  /** 
   * Maximum selectable date
   */
  maxDate?: Date | string;
  
  /**
   * BCP 47 locale tag driving month and weekday names, the first day of the
   * week, and the default displayed date format when `dateFormat` is omitted.
   * @default 'en-US'
   */
  locale?: string;

  /** 
   * Format for displaying dates (derived from `locale` when omitted)
   * @default 'MM/DD/YYYY'
   */
  dateFormat?: string;
  
  /** 
   * Label text for the datepicker field and dialog title.
   * This is separate from `dateHeadlineText`, which changes the modal headline
   * when no date is selected; set both to translate the whole picker.
   * @default 'Select date'
   * @example 'Select Date'
   */
  label?: string;

  /** Accessible name of the calendar dialog; defaults to the visible label. */
  ariaLabel?: string;
  
  /** 
   * Placeholder text for the input field
   * @example 'MM/DD/YYYY'
   */
  placeholder?: string;

  /** Cancel button text. @default 'Cancel' */
  cancelText?: string;

  /** Confirm button text in the modal footer. @default 'OK' */
  confirmText?: string;

  /** Save button text in the full-screen picker. @default 'Save' */
  saveText?: string;

  /**
   * Headline when no date is chosen. This does not change the field label or
   * dialog title; those come from `label`, so set both when translating.
   * @default 'Select date'
   */
  dateHeadlineText?: string;

  /**
   * Headline when no range is chosen. This does not change the field label or
   * dialog title; those come from `label`, so set both when translating.
   * @default 'Select range'
   */
  rangeHeadlineText?: string;

  /** Input label for a single date. @default 'Date' */
  dateInputLabel?: string;

  /** Input label for the start of a range. @default 'Start date' */
  startDateInputLabel?: string;

  /** Input label for the end of a range. @default 'End date' */
  endDateInputLabel?: string;

  /**
   * Input message for text that is not a date. `{format}` is replaced with the
   * picker's date format.
   * @default 'Enter a valid date ({format}).'
   */
  invalidDateText?: string;

  /** Input message for a date outside the bounds or disabled in specialDates. @default 'Date is not selectable.' */
  unselectableDateText?: string;

  /** Input message when a range's end is before its start. @default 'End date must be on or after start date.' */
  rangeOrderText?: string;

  /**
   * Docked input message for text that is not a selectable date. `{format}`
   * is replaced with the picker's date format.
   * @default 'Enter a selectable date ({format}).'
   */
  invalidDockedDateText?: string;

  /**
   * Docked input message for text that is not a selectable range. `{format}`
   * is replaced with the picker's date format.
   * @default 'Enter a selectable date range ({format}).'
   */
  invalidDockedRangeText?: string;

  /** Required message for a single date. @default 'Select a date.' */
  requiredDateText?: string;

  /** Required message for a range. @default 'Select a date range.' */
  requiredRangeText?: string;

  /**
   * Names the button that opens the picker when the field is empty.
   * @default "Choose date"
   */
  chooseDateLabel?: string;
  /**
   * Names the button that opens the picker with {date} set to the displayed date or full range.
   * @default "Change date, {date}"
   */
  changeDateLabel?: string;
  /**
   * Names the button that moves to the previous month.
   * @default "Previous month"
   */
  previousMonthLabel?: string;
  /**
   * Names the button that moves to the next month.
   * @default "Next month"
   */
  nextMonthLabel?: string;
  /**
   * Names the button that moves to the previous year.
   * @default "Previous year"
   */
  previousYearLabel?: string;
  /**
   * Names the button that moves to the next year.
   * @default "Next year"
   */
  nextYearLabel?: string;
  /**
   * Names the group of months in the month menu.
   * @default "Choose month"
   */
  monthMenuLabel?: string;
  /**
   * Names the group of years in the year menu.
   * @default "Choose year"
   */
  yearMenuLabel?: string;
  /**
   * Names the month menu button with {value} set to its displayed month.
   * @default "{value}, Select month"
   */
  monthMenuButtonLabel?: string;
  /**
   * Names the year menu button with {value} set to its displayed year or month and year.
   * @default "{value}, Select year"
   */
  yearMenuButtonLabel?: string;
  /**
   * Announces the month menu while editing the field, with {date} set to the localized month and year.
   * @default "Choose month, {date}"
   */
  monthMenuAnnouncementText?: string;
  /**
   * Announces the year menu while editing the field, with {date} set to the localized month and year.
   * @default "Choose year, {date}"
   */
  yearMenuAnnouncementText?: string;
  /**
   * Names the button that closes the full-screen picker.
   * @default "Close"
   */
  closeLabel?: string;
  /**
   * Names the button that switches from date input to the calendar.
   * @default "Switch to calendar"
   */
  switchToCalendarLabel?: string;
  /**
   * Names the button that switches from the calendar to date input.
   * @default "Switch to date input"
   */
  switchToDateInputLabel?: string;
  /**
   * Describes the keyboard shortcuts announced with the calendar grid.
   * @default "Use arrow keys for days, Home and End for the week, Page Up and Page Down for months, with Shift for years."
   */
  keyboardHelpText?: string;

  /** 
   * Additional CSS classes to add to the datepicker
   * @example 'form-field event-date'
   */
  class?: string;
  
  /** 
   * Component prefix for class names
   * @default 'mtrl'
   */
  prefix?: string;
  
  /**
   * Component name used in class generation
   */
  componentName?: string;
  
  /**
   * Whether to enable animation effects
   * @default true
   */
  animate?: boolean;

  /**
   * Whether pointer or Space selection also closes the picker. Enter on a
   * focused day accepts a single date and closes independently of this option.
   * @default false
   */
  closeOnSelect?: boolean;

  /**
   * Array of dates to highlight or disable
   */
  specialDates?: Array<{
    date: Date | string;
    highlight?: boolean;
    disabled?: boolean;
    tooltip?: string;
  }>;
}

/**
 * Date object with additional properties for rendering
 * @internal
 */
export interface CalendarDate {
  /** JavaScript Date object */
  date: Date;
  
  /** Day of the month (1-31) */
  day: number;
  
  /** Whether the date is in the current month being displayed */
  isCurrentMonth: boolean;
  
  /** Whether the date is today */
  isToday: boolean;
  
  /** Whether the date is selected */
  isSelected: boolean;
  
  /** Whether the date is disabled */
  isDisabled: boolean;
  
  /** Whether the date is the first date in a range */
  isRangeStart?: boolean;
  
  /** Whether the date is the last date in a range */
  isRangeEnd?: boolean;
  
  /** Whether the date is between start and end in a range */
  isRangeMiddle?: boolean;
}

/**
 * Calendar API interface for managing calendar navigation
 * @category Components
 */
export interface CalendarAPI {
  /** Updates the calendar view to display a specific month/year */
  goToDate: (date: Date) => void;
  
  /** Moves to the next month */
  nextMonth: () => void;
  
  /** Moves to the previous month */
  prevMonth: () => void;
  
  /** Moves to the next year */
  nextYear: () => void;
  
  /** Moves to the previous year */
  prevYear: () => void;
  
  /** Switches to day selection view */
  showDayView: () => void;
  
  /** Switches to month selection view */
  showMonthView: () => void;
  
  /** Switches to year selection view */
  showYearView: () => void;
  
  /** Gets the current calendar view */
  getCurrentView: () => string;
}

/**
 * DatePicker component interface
 * @category Components
 */
export interface DatePickerComponent<V = DatePickerValue> {
  /** The datepicker's main DOM element */
  element: HTMLElement;
  
  /** The input field DOM element */
  input: HTMLInputElement;
  
  /** API for managing calendar and selected dates */
  calendar: CalendarAPI;
  
  /** API for managing disabled state */
  disabled: {
    /** Enables the datepicker */
    enable: () => void;
    /** Disables the datepicker */
    disable: () => void;
    /** Checks if the datepicker is disabled */
    isDisabled: () => boolean;
  };
  
  /** API for managing component lifecycle */
  lifecycle: {
    /** Destroys the component and cleans up resources */
    destroy: () => void;
  };
  
  /**
   * Gets a class name with the component's prefix
   * @param name - Base class name
   * @returns Prefixed class name
   */
  getClass: (name: string) => string;
  
  /**
   * Opens the datepicker dropdown/modal. When it returns, `isOpen()` is true
   * and `open` has been emitted; the surface may be painted after `open()`
   * returns. On an open, disabled or read-only picker it does nothing. The
   * click that called it does not count as a click outside.
   * @returns The datepicker component for chaining
   */
  open: () => DatePickerComponent<V>;
  
  /**
   * Closes the datepicker dropdown/modal. When it returns, `isOpen()` is false
   * and `close` has been emitted. On a closed picker it does nothing.
   * @returns The datepicker component for chaining
   */
  close: () => DatePickerComponent<V>;

  /** Whether the dropdown or modal is open */
  isOpen: () => boolean;
  
  /**
   * Gets the selected date(s)
   * @returns Date object, array of two Date objects for range, or null if none selected
   */
  getValue: () => V;
  
  /**
   * Sets the selected date(s). Silent: only the user's choice emits `change`
   * @param value - Date, string, or array of dates for range selection
   * @returns The datepicker component for chaining
   */
  setValue: (value: DatePickerInput) => DatePickerComponent<V>;

  /** Read-only: the value shows and cannot change */
  setReadOnly: (readOnly: boolean) => DatePickerComponent<V>;

  /** Whether the picker is read-only */
  isReadOnly: () => boolean;

  /** Whether a date is required */
  setRequired: (required: boolean) => DatePickerComponent<V>;

  /**
   * False when a date is required and missing. A dialog variant's input is
   * read-only, which forms do not validate.
   */
  checkValidity: () => boolean;

  /** As checkValidity(), and shows the error on the field when false */
  reportValidity: () => boolean;

  /** The supporting text; empty or null shows the date format */
  setSupportingText: (text: string | null) => DatePickerComponent<V>;

  /** Names the calendar dialog; empty restores its visible label. */
  setAriaLabel: (label: string) => DatePickerComponent<V>;
  
  /**
   * Gets the formatted date string based on the selected date(s)
   * @returns Formatted date string or empty string if none selected
   */
  getFormattedValue: () => string;
  
  /**
   * Clears the selected date(s). Silent
   * @returns The datepicker component for chaining
   */
  clear: () => DatePickerComponent<V>;
  
  /**
   * Enables the datepicker
   * @returns The datepicker component for chaining
   */
  enable: () => DatePickerComponent<V>;
  
  /**
   * Disables the datepicker
   * @returns The datepicker component for chaining
   */
  disable: () => DatePickerComponent<V>;
  
  /**
   * Sets the minimum selectable date
   * @param date - Date object or string
   * @returns The datepicker component for chaining
   */
  setMinDate: (date: Date | string) => DatePickerComponent<V>;
  
  /**
   * Sets the maximum selectable date
   * @param date - Date object or string
   * @returns The datepicker component for chaining
   */
  setMaxDate: (date: Date | string) => DatePickerComponent<V>;
  
  /**
   * Destroys the datepicker component and cleans up resources
   */
  destroy: () => void;
  
  /**
   * Adds an event listener to the datepicker
   * @param event - Event name ('change', 'open', 'close', 'loaderror', etc.)
   * @param handler - Event handler function
   * @returns The datepicker component for chaining
   */
  on: <K extends keyof DatePickerEvents<V>>(event: K, handler: DatePickerEvents<V>[K]) => DatePickerComponent<V>;
  
  /**
   * Removes an event listener from the datepicker
   * @param event - Event name
   * @param handler - Event handler function
   * @returns The datepicker component for chaining
   */
  off: <K extends keyof DatePickerEvents<V>>(event: K, handler: DatePickerEvents<V>[K]) => DatePickerComponent<V>;
}

/** The visible words of a date picker, defaults applied. @internal */
export interface DatePickerLabels {
  cancel: string;
  confirm: string;
  save: string;
  selectDate: string;
  selectRange: string;
  date: string;
  startDate: string;
  endDate: string;
  invalidDate: string;
  unselectableDate: string;
  rangeOrder: string;
  selectableDate: string;
  selectableRange: string;
  requiredDate: string;
  requiredRange: string;
}

/** Internal calendar view model. Dates are local civil dates, without a time. */
export interface DatePickerState {
  labels: DatePickerLabels;
  /** Picker options used for spoken labels and announcements. */
  words: DatePickerConfig;
  selectedDate: Date | null;
  rangeEndDate: Date | null;
  currentView: DatePickerView;
  currentMonth: number;
  currentYear: number;
  focusedDate: Date;
  minDate: Date | null;
  maxDate: Date | null;
  locale: string;
  firstDayOfWeek: number;
  dateFormat: string;
  variant: DatePickerVariant;
  selectionMode: DatePickerSelectionMode;
  inputMode: boolean;
  prefix: string;
  id: string;
  label: string;
  specialDates: NonNullable<DatePickerConfig["specialDates"]>;
  isAllowed(date: Date): boolean;
  hasFocusedEdit(): boolean;
  /** Full screen: the first month of the rendered list, and how many follow. */
  listStart?: Date;
  listLength?: number;
}

/** Register the date picker's existing options with the component-defaults map. */
declare module "../../core/config/global" {
  interface ComponentConfigMap {
    datepicker?: Partial<DatePickerConfig>;
  }
}
