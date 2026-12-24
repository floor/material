// src/components/text-field/types.ts
import type { EventCallback } from "../../core/state/emitter";
import type { TextFieldLeadingPayload } from "./features/leading-icon";
import type { TextFieldTrailingPayload } from "./features/trailing-icon";

export type { TextFieldLeadingPayload };
export type { TextFieldTrailingPayload };

/**
 * Available TextField variants:
 * - `filled`: M3 Expressive filled field (no active indicator, 16dp corners)
 * - `outlined`: M3 Expressive outlined field (label inside, no notch, 16dp corners)
 * - `baseline`: M3 baseline filled field (active indicator, 4dp top corners)
 */
export type TextFieldVariant = "filled" | "outlined" | "baseline";

/**
 * TextField variant constants
 */
export const TEXT_FIELD_VARIANTS = {
  FILLED: "filled",
  OUTLINED: "outlined",
  BASELINE: "baseline",
} as const;

/**
 * Available TextField states
 */
export type TextFieldStates = "active" | "inactive" | "disabled";

/**
 * Available TextField density levels
 */
export type TextFieldDensity = "default" | "compact";

/**
 * TextField density constants
 */
export const TEXT_FIELD_DENSITY = {
  DEFAULT: "default",
  COMPACT: "compact",
} as const;

/**
 * Available TextField types
 */
export type TextFieldTypes =
  | "text"
  | "password"
  | "email"
  | "number"
  | "tel"
  | "url"
  | "search"
  | "multiline";

/**
 * TextField type constants
 */
export const TEXT_FIELD_TYPES = {
  TEXT: "text",
  PASSWORD: "password",
  EMAIL: "email",
  NUMBER: "number",
  TEL: "tel",
  URL: "url",
  SEARCH: "search",
  MULTILINE: "multiline",
} as const;

/**
 * Directionality of the native `<input>` or `<textarea>` inside a text field:
 * - `"auto"`: browser resolves direction from the text's first strong character
 * - `"ltr"`: always left-to-right (default for `email`, `url`, and `tel`)
 * - `"rtl"`: always right-to-left
 * - `"inherit"`: omit the native `dir` attribute so the control inherits the field's direction
 */
export type TextFieldInputDir = "auto" | "ltr" | "rtl" | "inherit";

/** Suggestions are plain text. A distinct value is written when the row is chosen. */
export type TextFieldSuggestion = string | { text: string; value?: string; disabled?: boolean };

/**
 * Configuration interface for the TextField component
 */
export interface TextFieldConfig {
  /** Input type (text, password, email, etc.) */
  type?: TextFieldTypes | string;

  /** Visual variant (filled, outlined, baseline) */
  variant?: TextFieldVariant | string;

  /** Density level (default, compact) */
  density?: TextFieldDensity | string;

  /** Input name attribute */
  name?: string;

  /** Label text */
  label?: string;

  /** Accessible name for the input; the visible label is the fallback. */
  ariaLabel?: string;

  /**
   * Put ariaLabel only on the input/handle, omitting the generated wrapper label.
   * Opt-in changes wrapper serialization and [aria-label] selectors.
   * @default false
   */
  controlLabelOnly?: boolean;


  /** Initial value */
  value?: string;

  /** Placeholder text */
  placeholder?: string;

  /** Whether input is required; the label gets an asterisk */
  required?: boolean;

  /**
   * No asterisk on a required field: M3 lets a form whose fields are mostly
   * required mark its optional ones instead
   */
  noAsterisk?: boolean;

  /** Whether text field is disabled */
  disabled?: boolean;

  /** Whether text field is readonly */
  readonly?: boolean;

  /** Maximum input length */
  maxLength?: number;

  /**
   * Multiline fields only: the fixed visible line count. The field is this many
   * body-large lines tall plus the variant's top inset and bottom padding and
   * border (rows: 1 is the single-line height), and scrolls inside beyond that.
   * Wins over maxRows with a development warning.
   */
  rows?: number;

  /**
   * Multiline fields only: the most lines the field auto-grows to before it
   * stays at that height and scrolls inside like a fixed-height field. Ignored
   * when rows is set.
   */
  maxRows?: number;

  /** Input pattern for validation */
  pattern?: string;

  /** Local suggestions for single-line text. An omitted list leaves the native input alone. */
  suggestions?: readonly TextFieldSuggestion[];

  /** Replace the default case-insensitive substring match. */
  filter?: (row: TextFieldSuggestion, query: string) => boolean;

  /** Native HTML autocomplete attribute, independent of suggestions. */
  autocomplete?: string;

  /**
   * The virtual keyboard a touch device shows for the input (its `inputmode`):
   * `"numeric"` a digits keypad, `"email"` one with `@` and `.`, `"none"` no
   * keyboard at all where the page provides its own.
   */
  inputMode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";

  /**
   * What the virtual keyboard's Enter key says (the input's `enterkeyhint`):
   * the step a form's flow expects next, such as "next" or "done".
   */
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";

  /**
   * Directionality of the native `<input>` or `<textarea>` (`dir` attribute).
   * Defaults to `"auto"` (or `"ltr"` for `email`, `url`, and `tel` types,
   * independently of `inputMode`). `"inherit"` omits the native `dir` attribute.
   */
  inputDir?: TextFieldInputDir;

  /** Leading icon HTML content. Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
  leadingIcon?: string;

  /** Mirror `leadingIcon` horizontally in RTL (`.mtrl-icon--directional`). @default false */
  leadingIconDirectional?: boolean;

  /**
   * Makes the leading icon a button with this accessible name (open a menu,
   * pick a date, …), emitting `leading` when activated; Tab lands on it before
   * the field. Without it the icon is decorative. M3 draws an interactive
   * leading icon as an icon button, as Compose's leading slot holds an
   * `IconButton`.
   */
  leadingIconLabel?: string;

  /** `leading` listener registered at creation. */
  onLeadingClick?: TextFieldEvents["leading"];
  /** Trailing icon HTML content. Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
  trailingIcon?: string;

  /** Mirror `trailingIcon` horizontally in RTL (`.mtrl-icon--directional`). @default false */
  trailingIconDirectional?: boolean;

  /**
   * Makes the trailing icon a button with this accessible name (clear, show
   * password, …), emitting `trailing` when activated. Without it the icon is
   * decorative. M3 draws an interactive trailing icon as an icon button, as
   * Compose's trailing slot holds an `IconButton`.
   */
  trailingIconLabel?: string;

  /**
   * Accessible status label for a non-interactive trailing icon (e.g. `"Error"`).
   * Renders the icon span with `role="img"` and `aria-label` instead of
   * `aria-hidden="true"`. Ignored when `trailingIconLabel` makes it a button.
   */
  trailingIconStatus?: string;

  /** `trailing` listener registered at creation. */
  onTrailingClick?: TextFieldEvents["trailing"];

  /**
   * Show a cancel (clear) icon button while the field is active (focused)
   * and has a value; activating it clears the value, keeps focus in the input
   * and fires the same `input` event typing would. The button sits inline-end
   * of the input, before any app `trailingIcon`, which keeps its slot.
   * Default off. (m3.material.io text fields: "An active state is shown by:
   * Cursor and cancel icon appearing; Label moving upward.")
   */
  clearButton?: boolean;

  /** Supporting text content */
  supportingText?: string;

  /** Whether supporting text indicates an error */
  error?: boolean;

  /** Prefix text to display before the input */
  prefixText?: string;

  /** Suffix text to display after the input */
  suffixText?: string;

  /** Additional CSS classes */
  class?: string;

  /** Prefix for class names */
  prefix?: string;

  /** Component name */
  componentName?: string;
}

/** Payload emitted by native input/change and autofill detection. */
export interface TextFieldValuePayload {
  value: string;
  isEmpty: boolean;
  isAutofilled: boolean;
}

/** Focus and blur report whether the input is empty, without a native event. */
export interface TextFieldFocusPayload {
  isEmpty: boolean;
}

/** Events emitted by the text input feature. setValue() is silent. */
export interface TextFieldEvents {
  /** The leading icon button was activated (`leadingIconLabel`) */
  leading: (payload: TextFieldLeadingPayload) => void;
  /** The trailing icon button was activated (`trailingIconLabel`) */
  trailing: (payload: TextFieldTrailingPayload) => void;
  input: (payload: TextFieldValuePayload) => void;
  change: (payload: TextFieldValuePayload) => void;
  focus: (payload: TextFieldFocusPayload) => void;
  blur: (payload: TextFieldFocusPayload) => void;
}

/**
 * TextField component interface
 */
export interface TextFieldComponent {
  /** The root element of the text field */
  element: HTMLElement;

  /**
   * The container: label, input, outline, icons and affixes, above the
   * supporting text row. Anchor popovers to it.
   */
  field: HTMLElement;

  /** The input element */
  input: HTMLInputElement | HTMLTextAreaElement;

  /** Gets the text field's value */
  getValue: () => string;

  /** Sets the text field's value */
  setValue: (value: string) => TextFieldComponent;

  /** Sets an attribute on the input element */
  setAttribute: (name: string, value: string) => TextFieldComponent;

  /** Gets an attribute from the input element */
  getAttribute: (name: string) => string | null;

  /** Removes an attribute from the input element */
  removeAttribute: (name: string) => TextFieldComponent;

  /** Sets the text field's variant (filled, outlined or baseline) */
  setVariant: (variant: TextFieldVariant) => TextFieldComponent;

  /** Gets the text field's current variant */
  getVariant: () => TextFieldVariant;

  /** Sets the text field's label text */
  setLabel: (text: string) => TextFieldComponent;

  /** Gets the text field's label text */
  getLabel: () => string;

  /** Leading icon element (if present) */
  leadingIcon: HTMLElement | null;

  /**
   * Sets the leading icon. `label` makes it a button with that accessible name,
   * an empty one makes it decorative; left out, the icon keeps what it is.
   */
  setLeadingIcon: (html: string, label?: string) => TextFieldComponent;

  /** Removes the leading icon */
  removeLeadingIcon: () => TextFieldComponent;

  /** Trailing icon element (if present) */
  trailingIcon: HTMLElement | null;

  /**
   * Sets the trailing icon. `label` makes it a button with that accessible name;
   * an empty `label` makes it non-interactive (decorative unless `options.status`
   * gives it a `role="img"` status label such as `"Error"`); left out, the icon
   * keeps its existing role and labels.
   */
  setTrailingIcon: (html: string, label?: string, options?: { status?: string }) => TextFieldComponent;

  /** Removes the trailing icon */
  removeTrailingIcon: () => TextFieldComponent;

  /** The cancel (clear) icon button element, when `clearButton` is on */
  clearButton: HTMLButtonElement | null;

  /** Turns the cancel icon button on or off after creation */
  setClearButton: (enabled: boolean) => TextFieldComponent;

  /** Makes the field required or optional, the label's asterisk with it */
  setRequired: (required: boolean) => TextFieldComponent;

  /** Whether the field is required */
  isRequired: () => boolean;

  /** Supporting text element (if present) */
  supportingTextElement: HTMLElement | null;

  /** Sets the supporting text content */
  setSupportingText: (text: string, isError?: boolean) => TextFieldComponent;

  /** Removes the supporting text */
  removeSupportingText: () => TextFieldComponent;

  /** Prefix text element (if present) */
  prefixTextElement: HTMLElement | null;

  /** Sets the prefix text content */
  setPrefixText: (text: string) => TextFieldComponent;

  /** Removes the prefix text */
  removePrefixText: () => TextFieldComponent;

  /** Suffix text element (if present) */
  suffixTextElement: HTMLElement | null;

  /** Sets the suffix text content */
  setSuffixText: (text: string) => TextFieldComponent;

  /** Removes the suffix text */
  removeSuffixText: () => TextFieldComponent;

  /** Manually update element positions (useful after DOM changes) */
  updatePositions: () => TextFieldComponent;

  /** Sets the error state of the text field */
  setError: (error: boolean, message?: string) => TextFieldComponent;

  /** Gets the current error state */
  isError: () => boolean;

  /** Sets the density of the text field */
  setDensity: (density: TextFieldDensity | string) => TextFieldComponent;

  /** Gets the current density setting */
  getDensity: () => string;

  /** Subscribes to input state events; keyboard events use input.addEventListener. */
  on: <K extends keyof TextFieldEvents>(event: K, handler: TextFieldEvents[K]) => TextFieldComponent;

  /** Removes event listener */
  off: <K extends keyof TextFieldEvents>(event: K, handler: TextFieldEvents[K]) => TextFieldComponent;

  /** Enables the text field */
  enable: () => TextFieldComponent;

  /** Disables the text field */
  disable: () => TextFieldComponent;

  /** Whether the text field is disabled */
  isDisabled: () => boolean;

  /** Destroys the text field component and cleans up resources */
  destroy: () => void;
}

/**
 * API options interface
 */
export interface ApiOptions {
  disabled: {
    enable: () => void;
    disable: () => void;
    isDisabled: () => boolean;
  };
  lifecycle: {
    destroy: () => void;
  };
}

/**
 * Base component interface
 */
export interface BaseComponent {
  element: HTMLElement;
  /** The prefixed class name, from createBase */
  getClass: (name: string) => string;
  input?: HTMLInputElement | HTMLTextAreaElement;
  config?: {
    prefix?: string;
    componentName?: string;
  };
  getValue?: () => string;
  setValue?: (value: string) => void;
  setAttribute?: (name: string, value: string) => void;
  getAttribute?: (name: string) => string | null;
  removeAttribute?: (name: string) => void;
  label?: {
    setText: (content: string) => void;
    getText: () => string;
  };
  leadingIcon?: HTMLElement | null;
  setLeadingIcon?: (html: string) => void;
  removeLeadingIcon?: () => void;
  trailingIcon?: HTMLElement | null;
  setTrailingIcon?: (html: string, label?: string) => void;
  removeTrailingIcon?: () => void;
  supportingTextElement?: HTMLElement | null;
  setSupportingText?: (text: string, isError?: boolean) => void;
  removeSupportingText?: () => void;
  prefixTextElement?: HTMLElement | null;
  setPrefixText?: (text: string) => void;
  removePrefixText?: () => void;
  suffixTextElement?: HTMLElement | null;
  setSuffixText?: (text: string) => void;
  removeSuffixText?: () => void;
  updateElementPositions?: () => void;
  on?: (event: string, handler: EventCallback) => void;
  off?: (event: string, handler: EventCallback) => void;
  disabled?: {
    enable: () => void;
    disable: () => void;
    isDisabled: () => boolean;
  };
  lifecycle?: {
    destroy: () => void;
  };
  errorState?: boolean;
  setError?: (error: boolean, message?: string) => void;
  isError?: () => boolean;
}


/**
 * Layout axis for a connected group of text fields (`createTextFieldGroup`).
 */
export type TextFieldGroupOrientation = "horizontal" | "vertical";

/**
 * A field accepted by `createTextFieldGroup`: any text field component
 * (carrying an `element`) or an `HTMLElement`.
 */
export type TextFieldGroupField = { readonly element: HTMLElement } | HTMLElement;

/**
 * Configuration for `createTextFieldGroup`.
 */
export interface TextFieldGroupConfig {
  /** Layout axis of the connected fields. @default "vertical" */
  orientation?: TextFieldGroupOrientation;
  /**
   * Row layout for two-axis connected blocks (the M3 card form: one field on
   * top, two side by side under it). Counts per row, in order; their sum must
   * equal `fields.length`. Absent means a single row/column on `orientation`
   * (the 3.22.0 behavior, unchanged).
   */
  rows?: readonly number[];
  /** Connected text field components or elements to mount in order. */
  fields?: readonly TextFieldGroupField[];
  /** Accessible name for the group (`role="group"`). */
  ariaLabel?: string;
  /** ID reference for the group's accessible name (`aria-labelledby`). */
  ariaLabelledBy?: string;
  /** Additional CSS classes for the group container. */
  class?: string;
  /** Class prefix override (defaults to the configured prefix). */
  prefix?: string;
}

/**
 * Connected text field group returned by `createTextFieldGroup`.
 */
export interface TextFieldGroupComponent {
  /** The group container element (`role="group"`). */
  readonly element: HTMLElement;
  /** Current layout axis. */
  readonly orientation: TextFieldGroupOrientation;
  /** Parsed row counts when a two-axis `rows` layout is used, else undefined. */
  readonly rows: readonly number[] | undefined;
  /** The field components or elements mounted in the group. */
  readonly fields: readonly TextFieldGroupField[];
  /** Removes the group container from the DOM. */
  destroy: () => void;
}

/**
 * Registers TextFieldConfig with the global defaults map, so
 * `setComponentDefaults("text-field", ...)` is typed without core
 * importing anything from this component.
 */
declare module "../../core/config/global" {
  interface ComponentConfigMap {
    "text-field"?: Partial<TextFieldConfig>;
  }
}
