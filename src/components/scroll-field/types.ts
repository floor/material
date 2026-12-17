// src/components/scroll-field/types.ts
/**
 * Public types for the standalone Material 3 Scroll Field component.
 * Spec: https://m3.material.io/components/scroll-fields
 *
 * @module scroll-field
 */

export type ScrollFieldValue = number | string;

export interface ScrollFieldOption {
  value: ScrollFieldValue;
  label?: string;
  disabled?: boolean;
}

export type ScrollFieldItem = ScrollFieldValue | ScrollFieldOption;

export type ScrollFieldSize = "small" | "medium" | "large" | "auto";

export type ScrollFieldSizing = "hug" | "fill" | "fixed";

export type ScrollFieldMode = "scroll" | "input";

export type ScrollFieldInputMode = "numeric" | "decimal" | "text";

export type ScrollFieldLabelPosition = "top" | "bottom";

export type ScrollFieldLabelAlign = "start" | "center" | "end";

export interface ScrollFieldEvent {
  value: ScrollFieldValue;
  index: number;
  mode: ScrollFieldMode;
  /** True once the field has come to rest or a typed value is committed. */
  final: boolean;
}

export type ScrollFieldEventType = "input" | "change" | "mode";

export interface ScrollFieldConfig {
  /** Ordered list of selectable values (numbers, decimals, strings, or option objects). */
  values: readonly ScrollFieldItem[];
  /** Initial selected value. Defaults to the first allowed item. */
  value?: ScrollFieldValue;
  /** Whether the list wraps endlessly from last to first. Default: false. */
  loop?: boolean;
  /** Width preset: small (100dp), medium (120dp), large (186dp), or auto. Default: "auto". */
  size?: ScrollFieldSize;
  /** Layout sizing: hug contents, fill container, or fixed. Default: "hug". */
  sizing?: ScrollFieldSizing;
  /** Interaction mode: vertical scroll rotor or direct text input. Default: "scroll". */
  mode?: ScrollFieldMode;
  /** Whether Enter/Space or clicking the centre value opens inline text input. Default: true. */
  textInput?: boolean;
  /** Virtual keyboard hint in input mode; auto-inferred from values when omitted. */
  inputMode?: ScrollFieldInputMode;
  /** Visible label rendered above the field (also used as accessible name if ariaLabel omitted). */
  label?: string;
  /** Where the label sits relative to the field: above (top) or below (bottom). Default: "top". */
  labelPosition?: ScrollFieldLabelPosition;
  /** Label alignment on the inline axis: start, center, or end. Start and end follow the reading direction. Default: "start". */
  labelAlign?: ScrollFieldLabelAlign;
  /** Accessible name for the spinbutton / text input. */
  ariaLabel?: string;
  /** Disables scrolling, clicking, keyboard navigation, and text input. */
  disabled?: boolean;
  /** Error state: boolean highlight or error message displayed below the field. */
  error?: boolean | string;
  /** Formats a value for display (e.g. zero-padding hours/minutes). */
  format?: (value: ScrollFieldValue) => string;
  /** Spoken/aria-valuetext formatter; defaults to format(). */
  text?: (value: ScrollFieldValue) => string;
  /** Alias for `text` (spoken/aria-valuetext formatter). */
  valueText?: (value: ScrollFieldValue) => string;
  /** Dynamic predicate for selectable values (e.g. minTime/maxTime bounds). */
  isAllowed?: (value: ScrollFieldValue) => boolean;
  /** Alias for `isAllowed`. */
  allowed?: (value: ScrollFieldValue) => boolean;
  /** Fires live while scrolling or typing. */
  onInput?: (event: ScrollFieldEvent) => void;
  /** Fires when scrolling settles or text input commits. */
  onChange?: (event: ScrollFieldEvent) => void;
  /** Convenience callback fired on both live (`final=false`) and settled (`final=true`) changes. */
  onSelect?: (value: ScrollFieldValue, final: boolean) => void;
  /** Fires when a complete value has been typed (useful for auto-advancing paired fields). */
  onTyped?: () => void;
  /** Fires if the field disconnects mid-gesture. */
  onLost?: () => void;
  /** Optional class prefix (defaults to "mtrl"). */
  prefix?: string;
  /** Optional extra CSS class(es) for the root element. */
  class?: string;
}

export interface ScrollFieldComponent {
  /** Root DOM element (wrapper holding optional label, field box, and optional error text). */
  element: HTMLElement;
  /** Returns the currently selected value, or undefined if values is empty. */
  getValue: () => ScrollFieldValue | undefined;
  /** Updates the selected value. Skips when the user is actively moving unless force is set. */
  setValue: (value: ScrollFieldValue, options?: { animate?: boolean; force?: boolean }) => ScrollFieldComponent;
  /** Alias for `setValue(value)` (programmatic sync, ignored while user is actively moving). */
  update: (value: ScrollFieldValue) => ScrollFieldComponent;
  /** Returns the currently selected item index (0-based). */
  getIndex: () => number;
  /** Updates the selected item by index. */
  setIndex: (index: number, options?: { animate?: boolean; force?: boolean }) => ScrollFieldComponent;
  /** Returns the current items list. */
  getValues: () => readonly ScrollFieldItem[];
  /** Replaces the items list and snaps to the nearest valid value. */
  setValues: (values: readonly ScrollFieldItem[]) => ScrollFieldComponent;
  /** Returns the current interaction mode ("scroll" | "input"). */
  getMode: () => ScrollFieldMode;
  /** Switches between "scroll" and "input" modes. */
  setMode: (mode: ScrollFieldMode) => ScrollFieldComponent;
  /** Toggles between "scroll" and "input" modes. */
  toggleMode: () => ScrollFieldComponent;
  /** Returns whether the field is disabled. */
  isDisabled: () => boolean;
  /** Enables or disables the field. */
  setDisabled: (disabled: boolean) => ScrollFieldComponent;
  /** Sets or clears the error state/message. */
  setError: (error: boolean | string) => ScrollFieldComponent;
  /** Moves the visible label above (top) or below (bottom) the field. */
  setLabelPosition: (position: ScrollFieldLabelPosition) => ScrollFieldComponent;
  /** Aligns the visible label on the inline axis (start, center, end; start/end follow direction). */
  setLabelAlign: (align: ScrollFieldLabelAlign) => ScrollFieldComponent;
  /** Returns whether the field is currently being dragged, wheeled, or animating. */
  isMoving: () => boolean;
  /** Stops any active motion. When finish is true, lands and emits final change. */
  stop: (finish?: boolean) => ScrollFieldComponent;
  /** Re-syncs aria-valuemin/valuemax and clamps to an allowed value if needed. */
  syncBounds: () => ScrollFieldComponent;
  /** Focuses the active interactive surface (spinbutton or text input). */
  focus: () => ScrollFieldComponent;
  /** Subscribes to "input", "change", or "mode" events. */
  on: (event: ScrollFieldEventType, handler: (detail: ScrollFieldEvent) => void) => ScrollFieldComponent;
  /** Unsubscribes a listener. */
  off: (event: ScrollFieldEventType, handler: (detail: ScrollFieldEvent) => void) => ScrollFieldComponent;
  /** Tears down listeners, active animations, and DOM references. */
  destroy: () => void;
}
