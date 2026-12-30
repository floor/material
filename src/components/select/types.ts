// src/components/select/types.ts
import type { MenuColor, MenuDensity, MenuSelectedIndicator, MenuTargetSize, MenuVariant } from "../menu/types";
import type { MenuOwner } from "../menu/inner";
import type { TextFieldComponent } from "../text-field/types";

/**
 * Available Select variants:
 * - `filled`: M3 Expressive filled field (no active indicator, 16dp corners)
 * - `outlined`: M3 Expressive outlined field (label inside, no notch, 16dp corners)
 * - `baseline`: M3 baseline filled field (active indicator, 4dp top corners)
 */
export type SelectVariant = "filled" | "outlined" | "baseline";

/**
 * Select variant constants
 */
export const SELECT_VARIANTS = {
  FILLED: "filled",
  OUTLINED: "outlined",
  BASELINE: "baseline",
} as const;

/**
 * Select option interface
 */
export interface SelectOption {
  /**
   * Unique identifier for the option
   */
  id: string;

  /**
   * Display text for the option
   */
  text: string;

  /**
   * Whether the option is disabled
   */
  disabled?: boolean;

  /**
   * Optional icon to display with the option.
   * Markup (HTML). Not sanitized by default: see Markup and sanitizing.
   */
  icon?: string;

  /**
   * Whether this option has a submenu
   */
  hasSubmenu?: boolean;

  /**
   * Optional array of submenu options (and optional dividers)
   * Only used when hasSubmenu is true
   */
  submenu?: Array<SelectOption | SelectDivider>;

  /**
   * Additional data associated with the option
   */
  data?: unknown;
}

/**
 * A visual divider between option groups in a Select menu.
 * Carries no value or display text; skipped by `getOptions()` and `setValue()`.
 */
export interface SelectDivider {
  /**
   * Discriminant identifying a visual divider entry
   */
  type: "divider";

  id?: never;
  text?: never;
  value?: never;
}

/**
 * The public entry type a select exposes: plain options unless the inferred
 * options array holds a divider, in which case dividers are included.
 */
export type SelectEntryUnion<Entry extends SelectOption | SelectDivider = SelectOption> =
  [Extract<Entry, SelectDivider>] extends [never] ? SelectOption : SelectOption | SelectDivider;

/**
 * Configuration interface for the Select component. `Entry` defaults to a
 * plain option, so dividers are opt-in through `SelectConfig<SelectOption |
 * SelectDivider>` (or inference from an options array that holds a divider).
 */
export interface SelectConfig<Entry extends SelectOption | SelectDivider = SelectOption> {
  /**
   * Array of options (and, when opted in, dividers) to display in the select menu
   */
  options?: Entry[];

  /**
   * Currently selected value (option id)
   */
  value?: string;

  /**
   * Visual variant (filled, outlined, baseline), rendered by the text field's
   * own variant. Defaults to TextField's default, Expressive filled.
   */
  variant?: SelectVariant | string;

  /**
   * The field's density, default or compact. A compact field opens a dense
   * menu: its lowest density step, unless `menuDensity` or `menu.density`
   * names one.
   */
  density?: "default" | "compact" | string;

  /**
   * A leading check on the selected option. A select shows it unless this is
   * `none`. A menu does not, until it is asked.
   * @default 'check'
   */
  selectedIndicator?: MenuSelectedIndicator;

  /**
   * The menu's density, from 0 to -3. This does not change the field's
   * `density`; a compact field makes it -3 unless this is set.
   * @default 0
   */
  menuDensity?: MenuDensity | string;

  /**
   * Label text
   */
  label?: string;

  /** Accessible name for the focused input; the visible label is the fallback. */
  ariaLabel?: string;

  /**
   * Input name attribute
   */
  name?: string;

  /**
   * Whether select is required
   */
  required?: boolean;

  /**
   * Options handed to the select's menu. By default the menu lives inside
   * the select's own element with no height of its own, which suits a short
   * list in a still surface; a long list, or a select inside a scrolling or
   * clipping container (a drawer, a sheet), wants the menu in the body with a
   * max height, so it is neither cropped nor taller than the screen.
   * @example { container: document.body, maxHeight: "320px" }
   */
  menu?: {
    /** Where the menu is mounted and positioned against; document.body for a menu that escapes a clipping container */
    container?: HTMLElement | null;
    /** The menu's max height (a CSS length); the list scrolls inside it */
    maxHeight?: string;
    /**
     * Whether the menu may take the other side of the field when it does not
     * fit below. `true` (the default) opens it on the side with more room and
     * caps the height there, so a long list scrolls. `false` keeps it on the
     * field's preferred side — capped and scrolling when it does not fit —
     * and a menu that fits is unaffected.
     * @default true
     */
    autoFlip?: boolean;
    /** The menu's variant: 'vertical' is the M3 expressive menu, items apart in a rounded container */
    variant?: MenuVariant;
    /** The vertical variant's colour mapping */
    color?: MenuColor;
    /** The menu's density, from 0 to -3. This does not change the field. */
    density?: MenuDensity | string;
    /** Dense menu items (32px min-height, compact padding and 16px icons). */
    dense?: boolean;
    /**
     * Interactive target sizing for dense popup rows (`'auto' | 'compact' | 'touch'`).
     * Forwarded unchanged to the popup menu; affects the popup only.
     */
    targetSize?: MenuTargetSize;
    /**
     * A leading check on the selected option. Omitted, the select shows the
     * check. `none` leaves the option unmarked.
     */
    selectedIndicator?: MenuSelectedIndicator;
  };

  /**
   * The popup's look. Omitted, it follows the variant: `"baseline"` when the
   * variant is `"baseline"`, otherwise the menu's expressive surface: its
   * rounded container with the expressive rows. `"baseline"` is the baseline
   * menu: a SurfaceContainer container with CornerExtraSmall at Level2, and
   * full-width baseline rows whose selected row is SurfaceContainerHighest.
   * An explicit `popupSurface` or `menu.variant` wins.
   */
  popupSurface?: "baseline" | "expressive";

  /**
   * `"top"` renders the menu next to the field, in the field's own tree (a
   * shadow root included), and shows it in the browser's top layer: above
   * every z-index and outside any clipping ancestor. `menu.container` is then
   * not used. See the menu's `layer`.
   */
  layer?: "top";

  /**
   * Whether select is disabled
   */
  disabled?: boolean;

  /**
   * Supporting text content
   */
  supportingText?: string;

  /**
   * Whether supporting text indicates an error
   */
  error?: boolean;

  /**
   * Menu placement relative to the text field
   */
  placement?: string;

  /**
   * Additional CSS classes
   */
  class?: string;

  /**
   * Prefix for class names
   */
  prefix?: string;

  /**
   * Component name
   */
  componentName?: string;

  /**
   * Event callbacks
   */
  on?: {
    /**
     * Called when the select value changes
     */
    change?: (event: SelectChangeEvent) => void;

    /**
     * Called when the select menu opens
     */
    open?: (event: SelectEvent) => void;

    /**
     * Called when the select menu closes
     */
    close?: (event: SelectEvent) => void;
  };
}

/**
 * Select component interface. `Entry` matches its config's entry type: plain
 * options by default, wider when the config opted into dividers.
 */
export interface SelectComponent<Entry extends SelectOption | SelectDivider = SelectOption> {
  /**
   * The root element of the select
   */
  element: HTMLElement;

  /**
   * The text field component
   */
  textField: TextFieldComponent;

  /**
   * Gets the select's current value (selected option id)
   */
  getValue: () => string | null;

  /**
   * Sets the select's value (by option id)
   * @param value - Option id to select, or null/undefined to clear
   * @returns Select component for chaining
   */
  setValue: (value: string | null | undefined) => SelectComponent<Entry>;

  /**
   * Clears the current selection
   * @returns Select component for chaining
   */
  clear: () => SelectComponent<Entry>;

  /**
   * Gets the select's current displayed text
   */
  getText: () => string;

  /**
   * Gets the selected option object
   */
  getSelectedOption: () => SelectOption | null;

  /**
   * Gets all selectable options (excluding divider entries) in their configured
   * tree shape, with nested submenu options preserved on each parent option's
   * `submenu` array.
   */
  getOptions: () => SelectOption[];

  /**
   * Sets new options
   * @param options - New options array (may include divider entries)
   * @returns Select component for chaining
   */
  setOptions: (options: Entry[]) => SelectComponent<Entry>;

  /**
   * Opens the select menu. When it returns, `isOpen()` is true, the input has
   * `aria-expanded="true"` and `open` has been emitted; the surface may be
   * painted after `open()` returns.
   * @param interactionType - The type of interaction ('mouse' or 'keyboard')
   * @returns Select component for chaining
   */
  open: (interactionType?: "mouse" | "keyboard") => SelectComponent<Entry>;

  /**
   * Closes the select menu. When it returns, `isOpen()` is false, the input
   * has `aria-expanded="false"` and `close` has been emitted; the surface
   * fades after that. `close()` then `open()` at once reopens it.
   * @returns Select component for chaining
   */
  close: () => SelectComponent<Entry>;

  /**
   * Checks if the menu is open
   */
  isOpen: () => boolean;

  /**
   * Sets the density of the select
   * @param density - The density level to set
   * @returns Select component for chaining
   */
  setDensity: (density: "default" | "compact" | string) => SelectComponent<Entry>;

  /**
   * Gets the current density setting
   * @returns The current density
   */
  getDensity: () => string;

  /**
   * Adds an event listener
   * @param event - Event name
   * @param handler - Event handler
   * @returns Select component for chaining
   */
  on: <T extends keyof SelectEvents>(
    event: T,
    handler: SelectEvents[T],
  ) => SelectComponent<Entry>;

  /**
   * Removes an event listener
   * @param event - Event name
   * @param handler - Event handler
   * @returns Select component for chaining
   */
  off: <T extends keyof SelectEvents>(
    event: T,
    handler: SelectEvents[T],
  ) => SelectComponent<Entry>;

  /**
   * Enables the select
   * @returns Select component for chaining
   */
  enable: () => SelectComponent<Entry>;

  /**
   * Disables the select
   * @returns Select component for chaining
   */
  disable: () => SelectComponent<Entry>;

  /** Whether the select is disabled */
  isDisabled: () => boolean;

  /**
   * Sets the error state on the select
   * @param error - Whether to show error state
   * @param message - Optional error message to display
   * @returns Select component for chaining
   */
  setError: (error: boolean, message?: string) => SelectComponent<Entry>;

  /**
   * Clears the error state on the select
   * @returns Select component for chaining
   */
  clearError: () => SelectComponent<Entry>;

  /**
   * Destroys the select component
   */
  destroy: () => void;
}

/**
 * What `open` and `close` carry. Neither can be cancelled: the select is
 * already open, or closed, when its listener runs. `change` cannot either:
 * the value has changed. None carries `preventDefault`.
 */
export interface SelectEvent {
  /**
   * The select component
   */
  select: SelectComponent;

  /**
   * Original DOM event if available
   */
  originalEvent?: Event;
}

/**
 * Select change event interface
 */
export interface SelectChangeEvent extends SelectEvent {
  /**
   * The selected option id
   */
  value: string | null;

  /**
   * The selected option text
   */
  text: string;

  /**
   * The complete selected option object
   */
  option: SelectOption;
}

/**
 * Select events interface for type-checking
 * @internal
 */
export interface SelectEvents {
  change: (event: SelectChangeEvent) => void;
  open: (event: SelectEvent) => void;
  close: (event: SelectEvent) => void;
}

/**
 * API options interface
 * @internal
 */
export interface ApiOptions {
  select: {
    getValue: () => string | null;
    setValue: (value: string | null | undefined) => void;
    clear: () => void;
    getText: () => string;
    getSelectedOption: () => SelectOption | null;
    getOptions: () => SelectOption[];
    setOptions: (options: Array<SelectOption | SelectDivider>) => void;
    open: () => void;
    close: () => void;
    isOpen: () => boolean;
  };
  events?: {
    on: <T extends keyof SelectEvents>(event: T, handler: SelectEvents[T]) => void;
    off: <T extends keyof SelectEvents>(event: T, handler: SelectEvents[T]) => void;
  };
  disabled: {
    enable: () => void;
    disable: () => void;
  };
  lifecycle: {
    destroy: () => void;
  };
}

/**
 * Select controller added by the menu feature
 * @internal
 */
export interface SelectController {
  getValue: () => string | null;
  setValue: (value: string | null | undefined) => BaseComponent;
  clear: () => BaseComponent;
  getText: () => string;
  getSelectedOption: () => SelectOption | null;
  getOptions: () => SelectOption[];
  setOptions: (options: Array<SelectOption | SelectDivider>) => BaseComponent;
  open: (event?: Event, interactionType?: "mouse" | "keyboard") => BaseComponent;
  close: (event?: Event) => BaseComponent;
  isOpen: () => boolean;
}

/**
 * Base component interface
 * @internal
 */
export interface BaseComponent extends MenuOwner {
  element: HTMLElement;
  textField?: TextFieldComponent;
  select?: SelectController;
  // Narrowed to match the public signature above. `handler: Function` is a
  // wider supertype of what the component actually accepts, and under
  // strictFunctionTypes a host promising to call a handler with anything
  // cannot take one that accepts a typed payload -- which is what made the
  // pipe in select.ts fail to resolve, typing every stage after it `unknown`.
  on?: <T extends keyof SelectEvents>(
    event: T,
    handler: SelectEvents[T]
  ) => void;
  off?: <T extends keyof SelectEvents>(
    event: T,
    handler: SelectEvents[T]
  ) => void;
  emit?: (event: string, data?: unknown) => void;
  disabled?: {
    enable: () => void;
    disable: () => void;
  };
  lifecycle?: {
    destroy: () => void;
  };
}
