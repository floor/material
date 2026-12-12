// src/components/scroll-field/types.ts

export type ScrollFieldPrimitive = number | string;

export interface ScrollFieldOption {
  value: ScrollFieldPrimitive;
  label?: string;
  disabled?: boolean;
}

export type ScrollFieldItem = ScrollFieldPrimitive | ScrollFieldOption;

export type ScrollFieldSize = "small" | "medium" | "large" | "auto";

export type ScrollFieldSizing = "hug" | "fill" | "fixed";

export type ScrollFieldMode = "scroll" | "input";

export interface ScrollFieldChangeDetail {
  value: ScrollFieldPrimitive;
  index: number;
  label: string;
  mode: ScrollFieldMode;
}

export interface ScrollFieldConfig {
  /** Ordered list of selectable values (numbers, decimals, strings, or option objects). */
  values: readonly ScrollFieldItem[];
  /** Initially selected value. Defaults to the first value. */
  value?: ScrollFieldPrimitive;
  /** Whether the list loops infinitely from last value to first. Default `false`. */
  loop?: boolean;
  /** Width preset: small (100dp), medium (120dp), large (186dp), or auto-inferred from label length. */
  size?: ScrollFieldSize;
  /** Container layout behaviour: hug contents, fill available width, or fixed size. */
  sizing?: ScrollFieldSizing;
  /** Initial interaction mode: `"scroll"` or direct `"input"`. Default `"scroll"`. */
  mode?: ScrollFieldMode;
  /** Optional visible label shown above the scroll field. */
  label?: string;
  /** Accessible name (falls back to `label` or `"Scroll field"`). */
  ariaLabel?: string;
  /** Disabled state. */
  disabled?: boolean;
  /** Error state (`true` highlights the field; a non-empty string also displays the message below). */
  error?: boolean | string;
  /** Optional formatter turning a value into its displayed text. */
  format?: (value: ScrollFieldPrimitive) => string;
  /** Optional accessible text formatter for aria-valuetext (defaults to formatted label). */
  ariaValueText?: (value: ScrollFieldPrimitive) => string;
  /** Optional predicate dynamically restricting which values may be selected. */
  isAllowed?: (value: ScrollFieldPrimitive) => boolean;
  /** Whether Space/Enter activates direct input mode (default `true`). */
  activateOnKey?: boolean;
  /** Optional callback fired when a typed numeric prefix uniquely identifies a value (cannot be extended). */
  onTypedComplete?: () => void;
  /** Optional class and CSS-variable overrides for composite hosts (e.g. time picker). */
  classes?: {
    field?: string;
    list?: string;
    item?: string;
    label?: string;
    offsetVar?: string;
    pitchVar?: string;
  };
  /** Optional CSS class prefix (default `"mtrl"`). */
  prefix?: string;
  /** Optional extra CSS class name(s) on the root element. */
  class?: string;
  /** Override inputmode for direct text input (`numeric`, `decimal`, `text`). */
  inputMode?: "numeric" | "decimal" | "text";
  /** Fired live while scrolling or typing. */
  onInput?: (detail: ScrollFieldChangeDetail) => void;
  /** Fired when a selection settles or direct input commits. */
  onChange?: (detail: ScrollFieldChangeDetail) => void;
}

export interface ScrollFieldComponent {
  /** Root container element (includes optional label, scroll/input box, and error message). */
  readonly element: HTMLElement;
  /** Interactive scroll-field box element (`role="spinbutton"`). */
  readonly fieldElement: HTMLElement;
  /** Direct text input element used in `"input"` mode. */
  readonly inputElement: HTMLInputElement;
  getValue(): ScrollFieldPrimitive;
  getValues(): readonly ScrollFieldPrimitive[];
  getIndex(): number;
  setValue(value: ScrollFieldPrimitive, options?: { animate?: boolean }): void;
  setValues(values: readonly ScrollFieldItem[]): void;
  getMode(): ScrollFieldMode;
  setMode(mode: ScrollFieldMode, options?: { focus?: boolean; pointer?: boolean }): void;
  toggleMode(options?: { focus?: boolean; pointer?: boolean }): ScrollFieldMode;
  isDisabled(): boolean;
  setDisabled(disabled: boolean): void;
  getError(): string | boolean;
  setError(error: boolean | string): void;
  /** Whether a pointer press, drag, spring, or throw is currently active. */
  moving(): boolean;
  /** Ends active motion; if `finish` is true, snaps to nearest allowed stop and commits, else restores last settled value. */
  stop(finish: boolean): void;
  /** Re-syncs allowed bounds and redraws items (e.g. when external min/max constraints change). */
  refresh(): void;
  on(event: "input" | "change", handler: (detail: ScrollFieldChangeDetail) => void): () => void;
  off(event: "input" | "change", handler: (detail: ScrollFieldChangeDetail) => void): void;
  focus(): void;
  destroy(): void;
}
