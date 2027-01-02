// src/components/timepicker/types.ts
import type { ForwardedEventPayload } from "../../core/dom/create";
import type { NormalizedEvent } from "../../core/utils/mobile";

/** Normalized touch-end event emitted by the interactive root on touch devices. */
export type TimePickerTapPayload = NormalizedEvent;

/** Horizontal swipe emitted by the interactive root on touch devices. */
export interface TimePickerSwipePayload {
  direction: "left" | "right";
  deltaX: number;
  deltaY: number;
}

/**
 * The committed 24-hour value carried by `change` and `confirm`.
 */
export interface TimePickerValueEvent {
  /** HH:MM, or HH:MM:SS with showSeconds */
  value: string;
}

/** A draft edit while the committed value remains available as `value`. */
export interface TimePickerInputEvent extends TimePickerValueEvent {
  /** The uncommitted 24-hour value shown in the open picker. */
  draftValue: string;
}

/** Events emitted by the picker API and its interactive root. */
export interface TimePickerEvents {
  /**
   * The committed 24-hour value (HH:MM, or HH:MM:SS with showSeconds), also
   * submitted by the form: once when OK commits a different time. setValue is
   * silent. Moves on the dial or in the fields are `input`.
   */
  change: (event: TimePickerValueEvent) => void;
  /** The committed value and draft as the dial, fields or AM/PM change. */
  input: (event: TimePickerInputEvent) => void;
  /** The confirmed 24-hour value, matching getValue() and the submitted form value. */
  confirm: (event: TimePickerValueEvent) => void;
  open: () => void;
  close: () => void;
  cancel: () => void;
  /** Root events; the dialog is inside the root, so its clicks and keys reach these too. */
  click: (payload: ForwardedEventPayload<MouseEvent, HTMLElement>) => void;
  keydown: (payload: ForwardedEventPayload<KeyboardEvent, HTMLElement>) => void;
  tap: (payload: TimePickerTapPayload) => void;
  swipe: (payload: TimePickerSwipePayload) => void;
}

/**
 * Time picker display type
 * @enum {string}
 */
export enum TIME_PICKER_TYPE {
  /** Clock dial-based time picker */
  DIAL = 'dial',
  /** Text input-based time picker */
  INPUT = 'input',
  /** Scroll fields that snap to a value (M3 Expressive) */
  SCROLL = 'scroll'
}

/**
 * Time picker orientation
 * @enum {string}
 */
export enum TIME_PICKER_ORIENTATION {
  /** Vertical layout (default on mobile) */
  VERTICAL = 'vertical',
  /** Horizontal layout */
  HORIZONTAL = 'horizontal'
}

/**
 * Time format (12-hour or 24-hour)
 * @enum {string}
 */
export enum TIME_FORMAT {
  /** 12-hour format with AM/PM */
  AMPM = '12h',
  /** 24-hour format */
  MILITARY = '24h'
}

/** A time format as the enum or its string value, `'12h'` or `'24h'` */
export type TimeFormat = TIME_FORMAT | `${TIME_FORMAT}`;
/** A time picker type as the enum or its string value, `'dial'`, `'input'` or `'scroll'` */
export type TimePickerType = TIME_PICKER_TYPE | `${TIME_PICKER_TYPE}`;
/** An orientation as the enum or its string value, `'vertical'` or `'horizontal'` */
export type TimePickerOrientation = TIME_PICKER_ORIENTATION | `${TIME_PICKER_ORIENTATION}`;
/** Visual style: the M3 Expressive look, or the labelled baseline look. */
export type TimePickerVariant = "expressive" | "baseline";

/**
 * Period of day for 12-hour format
 * @enum {string}
 */
export enum TIME_PERIOD {
  /** Morning */
  AM = 'AM',
  /** Afternoon/Evening */
  PM = 'PM'
}

/**
 * Configuration interface for the TimePicker component
 * @category Components
 */
export interface TimePickerConfig {
  /**
   * Initial time value in 24-hour format (HH:MM)
   * @example '14:30'
   */
  value?: string;

  /**
   * Form field name. A time picker renders no form control of its own, so it
   * submits nothing unless this is set; with it, a hidden input on the
   * picker's element carries the current time as 24-hour `HH:mm` — or
   * `HH:mm:ss` when `showSeconds` is on — whatever format the picker displays.
   */
  name?: string;

  /**
   * Type of time picker to display
   * @default TIME_PICKER_TYPE.DIAL
   */
  // The enum or its string value, as the other components take theirs
  type?: TimePickerType;

  /**
   * Shows the picker in the page, in its own element, instead of a dialog: no
   * Cancel and OK, and each choice commits, with `input` then `change`. For the
   * scroll and input types; M3 has no inline dial, so a dial becomes a scroll
   * picker. It is always open: `open()`, `close()` and `toggle()` do nothing.
   * Read once.
   * @default false
   */
  inline?: boolean;

  /**
   * Visual style of the dial. `'expressive'` (default) is the M3 Expressive
   * dial; `'baseline'` is the labelled opt-in for the baseline clock dial.
   * Read once.
   * @default 'expressive'
   */
  variant?: TimePickerVariant;

  /**
   * Time format to use (12h or 24h)
   * @default TIME_FORMAT.AMPM
   */
  format?: TimeFormat;

  /** Locale for day periods in the 12-hour picker. Omit for AM and PM. */
  locale?: string;

  /**
   * Layout orientation for the time picker
   * @default TIME_PICKER_ORIENTATION.VERTICAL
   */
  orientation?: TimePickerOrientation;

  /** Dial hand spring override. `fast-spatial` uses Expressive fast motion. `default-spatial` uses the 450 ms spring. */
  dialSpring?: "fast-spatial" | "default-spatial";

  /**
   * Title text for the time picker
   * @example 'Select departure time'
   */
  title?: string;

  /** Accessible dialog name; defaults to the title, then "Select time". */
  ariaLabel?: string;

  /**
   * Whether to show seconds selector
   * @default false
   */
  showSeconds?: boolean;

  /**
   * Additional CSS classes to add to the time picker
   * @example 'custom-picker dark-theme'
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
   * Earliest selectable time, 24-hour `HH:MM` or `HH:MM:SS`. Dial numbers and
   * AM/PM that cannot reach it are disabled, and a picked or typed time before
   * it moves up to it. `setValue` is not held to it.
   * @example '09:00'
   */
  minTime?: string;

  /**
   * Latest selectable time, 24-hour `HH:MM` or `HH:MM:SS`; as `minTime`, at the
   * other end.
   * @example '18:00'
   */
  maxTime?: string;

  /**
   * Minute step: dial minutes off it are disabled, a pointer between them picks
   * the nearest, and a typed minute rounds to it when committed.
   * @default 1
   */
  minuteStep?: number;

  /**
   * Second step, as `minuteStep`, when seconds are shown.
   * @default 1
   */
  secondStep?: number;

  /**
   * Custom text for cancel button
   * @default 'Cancel'
   */
  cancelText?: string;

  /**
   * Custom text for confirm button
   * @default 'OK'
   */
  confirmText?: string;

  /**
   * Label for the hour field
   * @default 'Hour'
   */
  hourLabel?: string;

  /**
   * Label for the minute field
   * @default 'Minute'
   */
  minuteLabel?: string;

  /**
   * Label for the second field
   * @default 'Second'
   */
  secondLabel?: string;

  /**
   * Names the group of time selectors above the dial.
   * @default "Time"
   */
  timeGroupLabel?: string;
  /**
   * Names the group of AM and PM choices.
   * @default "AM or PM"
   */
  periodGroupLabel?: string;
  /**
   * Names the button that switches to typed time input.
   * @default "Toggle input picker"
   */
  toggleInputLabel?: string;
  /**
   * Names the button that switches from input to the scroll picker.
   * @default "Toggle scroll picker"
   */
  toggleScrollLabel?: string;
  /**
   * Names the button that switches from input to the dial.
   * @default "Toggle dial picker"
   */
  toggleDialLabel?: string;
  /**
   * Names the hour selector above the dial in 12-hour mode, using {value} for the hour or passing that number to a function.
   * @default "Select hour: {value} o'clock"
   */
  hour12SelectorLabel?: string | ((value: number) => string);
  /**
   * Names the hour selector above the dial in 24-hour mode, using {value} for the hour or passing that number to a function.
   * @default "Select hour: {value} hours"
   */
  hour24SelectorLabel?: string | ((value: number) => string);
  /**
   * Names the minute selector above the dial, using {value} for the minute or passing that number to a function.
   * @default "Select minutes: {value} minutes"
   */
  minuteSelectorLabel?: string | ((value: number) => string);
  /**
   * Names the second selector above the dial, using {value} for the second or passing that number to a function.
   * @default "Select seconds: {value} seconds"
   */
  secondSelectorLabel?: string | ((value: number) => string);
  /**
   * Names the hour option on the dial in 12-hour mode, using {value} for the hour or passing that number to a function.
   * @default "Hour {value} of 12"
   */
  hour12DialLabel?: string | ((value: number) => string);
  /**
   * Names the hour option on the dial in 24-hour mode, using {value} for the hour or passing that number to a function.
   * @default "Hour {value}"
   */
  hour24DialLabel?: string | ((value: number) => string);
  /**
   * Names the minute option on the dial, using {value} for the minute or passing that number to a function.
   * @default "Minute {value} of 60"
   */
  minuteDialLabel?: string | ((value: number) => string);
  /**
   * Names the second option on the dial, using {value} for the second or passing that number to a function.
   * @default "{value} seconds"
   */
  secondDialLabel?: string | ((value: number) => string);
  /**
   * Names the hour value in the scroll field in 12-hour mode, using {value} for the hour or passing that number to a function.
   * @default "{value} o'clock"
   */
  hour12ScrollLabel?: string | ((value: number) => string);
  /**
   * Names the hour value in the scroll field in 24-hour mode, using {value} for the hour or passing that number to a function.
   * @default "{value} hours"
   */
  hour24ScrollLabel?: string | ((value: number) => string);
  /**
   * Names the minute value in the scroll field, using {value} for the minute or passing that number to a function.
   * @default "{value} minutes"
   */
  minuteScrollLabel?: string | ((value: number) => string);
  /**
   * Names the second value in the scroll field, using {value} for the second or passing that number to a function.
   * @default "{value} seconds"
   */
  secondScrollLabel?: string | ((value: number) => string);

  /**
   * Text for the AM option
   * @default 'AM'
   */
  amText?: string;

  /**
   * Text for the PM option
   * @default 'PM'
   */
  pmText?: string;

  /**
   * Whether the time picker is open when the factory returns: `isOpen()` is
   * true and `open` has been emitted (to `onOpen`). Its surface is shown a
   * task later, in the place the picker has been put by then, or in the body.
   * It was `isOpen`, the name of the method that reads the state.
   * @default false
   */
  open?: boolean;

  /**
   * Whether the picker is disabled: it does not open
   * @default false
   */
  disabled?: boolean;

  /**
   * Where the dialog is appended. By default it stays in the component's own
   * element, as the other modals' do; it was document.body.
   * @default the component's element
   */
  container?: string | HTMLElement;

  /**
   * Custom icon for the clock button
   */
  clockIcon?: string;

  /**
   * Custom icon for the keyboard button
   */
  keyboardIcon?: string;

  /**
   * Custom icon for the button that goes back to the scroll fields
   */
  scrollIcon?: string;

  /**
   * `change` listener registered at creation. The user commits a new time on
   * OK; setValue is silent. The argument is `{ value }` (HH:MM, or HH:MM:SS).
   */
  onChange?: TimePickerEvents["change"];

  /**
   * `input` listener registered at creation, as the draft changes while the
   * picker is open.
   */
  onInput?: TimePickerEvents["input"];

  /**
   * `open` listener registered at creation.
   */
  onOpen?: TimePickerEvents["open"];

  /**
   * `close` listener registered at creation.
   */
  onClose?: TimePickerEvents["close"];

  /**
   * `confirm` listener registered at creation. The argument is `{ value }`,
   * the same 24-hour string `getValue()` returns.
   */
  onConfirm?: TimePickerEvents["confirm"];

  /**
   * `cancel` listener registered at creation.
   */
  onCancel?: TimePickerEvents["cancel"];
}

/**
 * Configuration as it leaves `createBaseConfig`.
 *
 * `TimePickerConfig` marks these optional because a caller may omit them.
 * Once the defaults have been merged they are all present, and everything
 * downstream — the renderer, the clock dial, the API — reads them as such.
 * Saying so here is what lets that hold without each reader guessing.
 * @category Components
 * @internal
 */
export type ResolvedTimePickerConfig = TimePickerConfig &
  Required<
    Pick<
      TimePickerConfig,
      | "type"
      | "variant"
      | "format"
      | "orientation"
      | "showSeconds"
      | "minuteStep"
      | "secondStep"
      | "cancelText"
      | "confirmText"
      | "hourLabel"
      | "minuteLabel"
      | "secondLabel"
      | "amText"
      | "pmText"
      | "open"
      | "clockIcon"
      | "keyboardIcon"
      | "scrollIcon"
      | "prefix"
    >
  > & {
    /** The dialog title's id, unique per picker. */
    titleId?: string;
    /** What the toggle goes to from the input type. */
    alternate?: TIME_PICKER_TYPE;
  };

/**
 * Time value object
 * @category Components
 */
export interface TimeValue {
  /** Hours (0-23) */
  hours: number;
  /** Minutes (0-59) */
  minutes: number;
  /** Seconds (0-59), optional */
  seconds?: number;
  /** AM/PM for 12-hour format */
  period?: TIME_PERIOD;
}

/**
 * TimePicker component interface
 * @category Components
 */
export interface TimePickerComponent {
  /** The time picker's container DOM element */
  element: HTMLElement;

  /** Modal container element */
  modalElement: HTMLElement;

  /** Dialog container element */
  dialogElement: HTMLElement;

  /** Whether the time picker is currently open */
  isOpen: () => boolean;

  /**
   * Opens the time picker. When it returns, `isOpen()` is true and `open` has
   * been emitted; the surface may be painted after `open()` returns. On an
   * open or disabled picker it does nothing.
   * @returns The time picker component for chaining
   */
  open: () => TimePickerComponent;

  /**
   * Closes the time picker
   * @returns The time picker component for chaining
   */
  close: () => TimePickerComponent;

  /**
   * Toggles the time picker open/closed state
   * @returns The time picker component for chaining
   */
  toggle: () => TimePickerComponent;

  /**
   * Gets the current time value
   * @returns Current time string in 24-hour format (HH:MM, or HH:MM:SS when showSeconds is true)
   */
  getValue: () => string;

  /**
   * Gets the current time as a TimeValue object
   * @returns Current time object with hours, minutes, seconds, and period
   */
  getTimeObject: () => TimeValue;

  /**
   * Sets the time value. Silent: neither `change` nor onChange
   * @param time - Time string in 24-hour format (HH:MM or HH:MM:SS)
   * @returns The time picker component for chaining
   */
  setValue: (time: string) => TimePickerComponent;

  /**
   * Sets the time picker type (dial, input or scroll)
   * @param type - Time picker type
   * @returns The time picker component for chaining
   */
  setType: (type: TimePickerType) => TimePickerComponent;

  /**
   * Gets the current time picker type
   * @returns Current time picker type
   */
  getType: () => TIME_PICKER_TYPE;

  /**
   * Sets the time format (12h or 24h)
   * @param format - Time format
   * @returns The time picker component for chaining
   */
  setFormat: (format: TimeFormat) => TimePickerComponent;

  /**
   * Gets the current time format
   * @returns Current time format
   */
  getFormat: () => TIME_FORMAT;

  /**
   * Sets the time picker orientation
   * @param orientation - Time picker orientation
   * @returns The time picker component for chaining
   */
  setOrientation: (orientation: TimePickerOrientation) => TimePickerComponent;

  /**
   * Gets the current time picker orientation
   * @returns Current time picker orientation
   */
  getOrientation: () => TIME_PICKER_ORIENTATION;

  /**
   * Sets the time picker title
   * @param title - Title text
   * @returns The time picker component for chaining
   */
  setTitle: (title: string) => TimePickerComponent;

  /** Names the dialog; empty restores its title or "Select time". */
  setAriaLabel: (label: string) => TimePickerComponent;

  /**
   * Gets the current time picker title
   * @returns Current title text
   */
  getTitle: () => string;

  /** Enables the picker */
  enable: () => TimePickerComponent;

  /** Disables the picker: it does not open, and an open one is cancelled */
  disable: () => TimePickerComponent;

  /** Whether the picker is disabled */
  isDisabled: () => boolean;

  /**
   * Destroys the time picker component and cleans up resources
   */
  destroy: () => void;

  /**
   * Adds an event listener to the time picker
   * @param event - Event name ('change', 'open', 'close', etc.)
   * @param handler - Event handler function
   * @returns The time picker component for chaining
   */
  on: <K extends keyof TimePickerEvents>(event: K, handler: TimePickerEvents[K]) => TimePickerComponent;

  /**
   * Removes an event listener from the time picker
   * @param event - Event name
   * @param handler - Event handler function
   * @returns The time picker component for chaining
   */
  off: <K extends keyof TimePickerEvents>(event: K, handler: TimePickerEvents[K]) => TimePickerComponent;
}

/** Register the time picker's options with the component-defaults map. */
declare module "../../core/config/global" {
  interface ComponentConfigMap {
    "time-picker"?: Partial<TimePickerConfig>;
  }
}
