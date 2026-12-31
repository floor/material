// src/elements/scroll-field.ts
/**
 * `<m-scroll-field>`: the standalone Material 3 Scroll Field as a
 * form-associated custom element.
 *
 * The attributes are the defaults and the live properties the state, as on the
 * other form controls: `value`, `values`, `mode` and `disabled` write their
 * attributes when they change, and a change of an attribute moves the live
 * state. `value` is the model: the attribute is the default that `form.reset()`
 * restores. The label sits above the field by default (`label-position`
 * `top|bottom` moves it) and aligns to the inline start (`label-align`
 * `start|center|end`; start and end follow the reading direction).
 *
 * `allow-text-input` turns inline text entry off (`false`); without it,
 * Enter/Space or a click on the active row opens the input. The element takes
 * part in forms: it submits its value under `name`, `required` reports
 * `valueMissing`, `disabled` or a disabled fieldset omits it, and `form.reset()`
 * restores the default value.
 *
 * Events `input`, `change` and `mode` bubble and are composed, with
 * `{ value, index, mode, final }` detail.
 *
 * Parts: `scroll-field`, `field-label`, `container`, `list`, `item`, `label`,
 * `input`, `error-text`, among others.
 *
 * @module elements
 */

import createScrollField from "../components/scroll-field/scroll-field";
import type {
  ScrollFieldComponent,
  ScrollFieldConfig,
  ScrollFieldEvent,
  ScrollFieldEventType,
  ScrollFieldItem,
  ScrollFieldLabelAlign,
  ScrollFieldLabelPosition,
  ScrollFieldMode,
  ScrollFieldValue,
} from "../components/scroll-field/types";
import { shadowHost } from "../core/dom/shadow-host";
import { defineElement, type DefineOptions, type ElementEvents, type ElementHost, type ElementInstance, type ElementSpec } from "./define";

const parseValuesAttr = (raw: string | null): ScrollFieldItem[] => {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed as ScrollFieldItem[];
    } catch {
      // fall through to comma-separated parsing
    }
  }
  return trimmed.split(",").map((part) => {
    const token = part.trim();
    const num = Number(token);
    return token !== "" && !Number.isNaN(num) ? num : token;
  });
};

const itemValue = (item: ScrollFieldItem): ScrollFieldValue =>
  typeof item === "string" || typeof item === "number" ? item : item.value;

const resolveValueAttr = (raw: string | null, items: readonly ScrollFieldItem[]): ScrollFieldValue | undefined => {
  if (raw === null) return undefined;
  if (items.length > 0) {
    for (const item of items) {
      if (String(itemValue(item)) === raw) return itemValue(item);
    }
    const num = Number(raw);
    if (raw !== "" && !Number.isNaN(num)) {
      for (const item of items) {
        if (itemValue(item) === num) return num;
      }
    }
    return raw;
  }
  const num = Number(raw);
  return raw !== "" && !Number.isNaN(num) ? num : raw;
};

/** Values as the attribute spells them: plain JSON values, or the options as authored. */
const serializeValues = (items: readonly ScrollFieldItem[]): string =>
  JSON.stringify(items.map((item) =>
    typeof item === "string" || typeof item === "number"
      ? item
      : {
          value: item.value,
          ...(item.label !== undefined ? { label: item.label } : {}),
          ...(item.disabled !== undefined ? { disabled: item.disabled } : {}),
        }));

/** Event detail: the selected value, its row, the mode and whether it settled. */
const detail = (payload: unknown): ScrollFieldEvent => payload as ScrollFieldEvent;

const labelPositionOf = (value: ScrollFieldLabelPosition | string | null | undefined): ScrollFieldLabelPosition =>
  value === "bottom" ? "bottom" : "top";

const labelAlignOf = (value: ScrollFieldLabelAlign | string | null | undefined): ScrollFieldLabelAlign =>
  value === "center" ? "center" : value === "end" ? "end" : "start";

/** The element's component: the factory instance plus the element-layer pieces. */
export interface ScrollFieldElementComponent {
  element: HTMLElement;
  /** The factory component behind the element. */
  scroll: ScrollFieldComponent;
  getValue: () => ScrollFieldValue | undefined;
  setValue: (value: ScrollFieldValue, options?: { animate?: boolean; force?: boolean }) => ScrollFieldElementComponent;
  update: (value: ScrollFieldValue) => ScrollFieldElementComponent;
  getIndex: () => number;
  setIndex: (index: number, options?: { animate?: boolean; force?: boolean }) => ScrollFieldElementComponent;
  getValues: () => readonly ScrollFieldItem[];
  setValues: (values: readonly ScrollFieldItem[]) => ScrollFieldElementComponent;
  getMode: () => ScrollFieldMode;
  setMode: (mode: ScrollFieldMode) => ScrollFieldElementComponent;
  toggleMode: () => ScrollFieldElementComponent;
  isDisabled: () => boolean;
  setDisabled: (disabled: boolean) => ScrollFieldElementComponent;
  setError: (error: boolean | string) => ScrollFieldElementComponent;
  setLabelPosition: (position: ScrollFieldLabelPosition) => ScrollFieldElementComponent;
  setLabelAlign: (align: ScrollFieldLabelAlign) => ScrollFieldElementComponent;
  isMoving: () => boolean;
  stop: (finish?: boolean) => ScrollFieldElementComponent;
  syncBounds: () => ScrollFieldElementComponent;
  focus: () => ScrollFieldElementComponent;
  required: boolean;
  on: (event: ScrollFieldEventType, handler: (detail: ScrollFieldEvent) => void) => ScrollFieldElementComponent;
  off: (event: ScrollFieldEventType, handler: (detail: ScrollFieldEvent) => void) => ScrollFieldElementComponent;
  destroy: () => void;
}

export interface ScrollFieldElementConfig extends ScrollFieldConfig {
  required?: boolean;
}

const hosts = new WeakMap<ScrollFieldElementComponent, ElementHost<ScrollFieldElementComponent>>();
/** Each host's default value attribute, restored by form.reset(). */
const defaults = new WeakMap<HTMLElement, string | null>();

let missing: string | null = null;
/** The browser's own message for a required value left empty. */
const valueMissingMessage = (): string =>
  (missing ??= Object.assign(document.createElement("input"), { type: "text", required: true }).validationMessage ||
    "Please fill out this field.");

const hostOf = (c: ScrollFieldElementComponent): HTMLElement | null => shadowHost(c.element.getRootNode()) as HTMLElement | null;

const setHostAttr = (host: HTMLElement | null, name: string, value: string | null): void => {
  if (!host) return;
  if (value === null) {
    if (host.hasAttribute(name)) host.removeAttribute(name);
  } else if (host.getAttribute(name) !== value) {
    host.setAttribute(name, value);
  }
};

const reflectValue = (c: ScrollFieldElementComponent): void => {
  const value = c.getValue();
  setHostAttr(hostOf(c), "value", value === undefined ? null : String(value));
};

const reflectValues = (c: ScrollFieldElementComponent): void => {
  setHostAttr(hostOf(c), "values", serializeValues(c.getValues()));
};

const validate = (c: ScrollFieldElementComponent): void => {
  const internals = hosts.get(c)?.internals;
  if (!internals) return;
  if (!c.isDisabled() && c.required && c.getValue() === undefined) internals.setValidity({ valueMissing: true }, valueMissingMessage());
  else internals.setValidity({});
};

const create = (config: ScrollFieldElementConfig): ScrollFieldElementComponent => {
  const { required = false, ...factoryConfig } = config;
  // Properties set before upgrade arrive raw (a `values` string from an adapter
  // prop, a `value` that is the string an attribute would spell).
  const rawValues = (factoryConfig as { values?: unknown }).values;
  const values = typeof rawValues === "string"
    ? parseValuesAttr(rawValues)
    : Array.isArray(rawValues) ? (rawValues as readonly ScrollFieldItem[]) : [];
  let initial = factoryConfig.value;
  if (typeof initial === "string") initial = resolveValueAttr(initial, values) ?? initial;
  const scroll = createScrollField({
    ...factoryConfig, values, ...(initial !== undefined ? { value: initial } : {}), __elementLayer: true,
  } as ScrollFieldConfig);
  const comp: ScrollFieldElementComponent = {
    element: scroll.element,
    scroll,
    getValue: () => scroll.getValue(),
    setValue(value, options) {
      const before = scroll.getValue();
      scroll.setValue(value, options);
      if (scroll.getValue() !== before) reflectValue(comp);
      return comp;
    },
    update(value) {
      return comp.setValue(value);
    },
    getIndex: () => scroll.getIndex(),
    setIndex(index, options) {
      scroll.setIndex(index, options);
      reflectValue(comp);
      return comp;
    },
    getValues: () => scroll.getValues(),
    setValues(values) {
      scroll.setValues(values);
      reflectValues(comp);
      validate(comp);
      return comp;
    },
    getMode: () => scroll.getMode(),
    setMode(mode) {
      scroll.setMode(mode);
      return comp;
    },
    toggleMode() {
      scroll.toggleMode();
      return comp;
    },
    isDisabled: () => scroll.isDisabled(),
    setDisabled(disabled) {
      const host = hostOf(comp);
      // The attribute update applies the fieldset's effective state. With no
      // attribute change there is no callback to keep the control disabled.
      if (host && host.hasAttribute("disabled") !== disabled) host.toggleAttribute("disabled", disabled);
      else scroll.setDisabled(disabled || !!host?.matches(":disabled"));
      return comp;
    },
    setError(error) {
      scroll.setError(error);
      return comp;
    },
    setLabelPosition(position) {
      const resolved = labelPositionOf(position);
      scroll.setLabelPosition(resolved);
      setHostAttr(hostOf(comp), "label-position", resolved === "bottom" ? "bottom" : null);
      return comp;
    },
    setLabelAlign(align) {
      const resolved = labelAlignOf(align);
      scroll.setLabelAlign(resolved);
      setHostAttr(hostOf(comp), "label-align", resolved === "start" ? null : resolved);
      return comp;
    },
    isMoving: () => scroll.isMoving(),
    stop(finish) {
      scroll.stop(finish);
      return comp;
    },
    syncBounds() {
      scroll.syncBounds();
      return comp;
    },
    focus() {
      scroll.focus();
      return comp;
    },
    required: !!required,
    on(event, handler) {
      scroll.on(event, handler);
      return comp;
    },
    off(event, handler) {
      scroll.off(event, handler);
      return comp;
    },
    destroy: () => scroll.destroy(),
  };
  return comp;
};

/** Sets the live value from a restored string state against the current list. */
const restoreValue = (c: ScrollFieldElementComponent, state: string): void => {
  for (const item of c.getValues()) {
    const value = itemValue(item);
    if (String(value) === state) {
      c.setValue(value);
      return;
    }
  }
  c.setValue(state);
};

const scrollFieldSpec = {
  name: "scroll-field",
  create: (config) => create(config as unknown as ScrollFieldElementConfig),
  styles: ["scroll-field"],
  hostStyles: ":host{display:inline-flex;vertical-align:top}:host([sizing='fill']){display:flex;width:100%}",
  attributes: {
    values: {
      type: "string",
      // Carries its config key so code generators map it to the factory option.
      config: "values",
      update: (c, v) => {
        c.scroll.setValues(parseValuesAttr(v == null ? null : String(v)));
        reflectValue(c);
        validate(c);
      },
    },
    value: {
      type: "string",
      config: "value",
      update: (c, v, host) => {
        if (v === null) {
          // An authored removal no longer restores this default on reset; the
          // element's own reflection only removes it when the value is gone.
          if (c.getValue() !== undefined) defaults.set(host, null);
          return;
        }
        const raw = String(v);
        const previous = c.getValue();
        // An authored change moves the default the form restores; the element's
        // own reflection writes the value the state already has.
        if (previous === undefined || String(previous) !== raw) defaults.set(host, raw);
        const parsed = resolveValueAttr(raw, c.getValues());
        if (parsed !== undefined) c.scroll.setValue(parsed);
      },
    },
    loop: { type: "boolean", config: "loop" },
    size: { type: "string", config: "size" },
    sizing: { type: "string", config: "sizing" },
    mode: {
      type: "string",
      config: "mode",
      update: (c, v) => {
        c.scroll.setMode(v === "input" ? "input" : "scroll");
      },
    },
    "input-mode": { type: "string", config: "inputMode" },
    label: { type: "string", config: "label" },
    "label-position": {
      type: "string",
      config: "labelPosition",
      update: (c, v) => void c.scroll.setLabelPosition(labelPositionOf(v == null ? null : String(v))),
    },
    "label-align": {
      type: "string",
      config: "labelAlign",
      update: (c, v) => void c.scroll.setLabelAlign(labelAlignOf(v == null ? null : String(v))),
    },
    "aria-label": { type: "string", config: "ariaLabel" },
    "allow-text-input": { type: "boolean-value", config: "textInput" },
    disabled: {
      type: "boolean",
      config: "disabled",
      update: (c, v) => void c.scroll.setDisabled(!!v),
    },
    required: {
      type: "boolean",
      config: "required",
      global: false,
      update: (c, v) => {
        c.required = !!v;
        validate(c);
      },
    },
    error: {
      type: "string",
      config: "error",
      update: (c, v) => void c.scroll.setError(v == null ? false : String(v)),
    },
  },
  properties: {
    value: {
      get: (c) => c.getValue(),
      set: (c, v) => {
        const items = c.getValues();
        const resolved = typeof v === "string" ? resolveValueAttr(v, items) ?? v : v;
        c.setValue(resolved as ScrollFieldValue, { force: resolved !== c.getValue() && !c.isMoving() });
      },
      config: "value",
    },
    values: {
      get: (c) => c.getValues(),
      set: (c, v) => {
        const items = typeof v === "string" ? parseValuesAttr(v) : Array.isArray(v) ? v as ScrollFieldItem[] : null;
        if (!items) return;
        const host = hostOf(c);
        if (host) host.setAttribute("values", serializeValues(items));
        else c.setValues(items);
      },
      config: "values",
    },
    mode: {
      get: (c) => c.getMode(),
      set: (c, v) => {
        if (v !== "scroll" && v !== "input") return;
        const host = hostOf(c);
        if (host) host.setAttribute("mode", v);
        else c.setMode(v);
      },
      config: "mode",
    },
    disabled: {
      // Like a native input, the property reflects only the host's own
      // attribute. The component also follows a disabled fieldset.
      get: (c) => hostOf(c)?.hasAttribute("disabled") ?? c.isDisabled(),
      set: (c, v) => {
        const host = hostOf(c);
        if (host) host.toggleAttribute("disabled", Boolean(v));
        else c.setDisabled(Boolean(v));
      },
      config: "disabled",
    },
    labelPosition: {
      get: (c) => labelPositionOf(hostOf(c)?.getAttribute("label-position")),
      set: (c, v) => void c.setLabelPosition(labelPositionOf(v as string)),
    },
    labelAlign: {
      get: (c) => labelAlignOf(hostOf(c)?.getAttribute("label-align")),
      set: (c, v) => void c.setLabelAlign(labelAlignOf(v as string)),
    },
  },
  model: "value" as const,
  methods: [
    "setValue", "update", "getValue", "setIndex", "getIndex", "setValues", "getValues",
    "setMode", "getMode", "toggleMode", "setDisabled", "isDisabled", "setError",
    "setLabelPosition", "setLabelAlign", "isMoving", "stop", "syncBounds", "focus",
  ] as const,
  events: {
    change: { detail },
    input: { detail },
    // Mode is UI state beside the model: it leaves the element clean.
    mode: { detail, state: true },
  },
  form: {
    value: (c, host) => {
      validate(c);
      if (c.isDisabled() || host.hasAttribute("disabled")) return null;
      const value = c.getValue();
      return value === undefined ? null : String(value);
    },
    events: ["change"],
    activate: (c) => void c.focus(),
    state: (c) => {
      const value = c.getValue();
      return value === undefined ? null : String(value);
    },
    restore: (c, state) => restoreValue(c, state),
    reset: (_c, host) => {
      const value = defaults.get(host) ?? null;
      if (value === null) host.removeAttribute("value");
      else if (host.getAttribute("value") !== value) host.setAttribute("value", value);
    },
    disable: (c, disabled) => {
      c.scroll.setDisabled(disabled);
      validate(c);
    },
  },
  config: (host) => {
    const rawValues = host.getAttribute("values");
    const rawValue = host.getAttribute("value");
    const values = parseValuesAttr(rawValues);
    return {
      values,
      ...(rawValue !== null ? { value: resolveValueAttr(rawValue, values) } : {}),
      size: (host.getAttribute("size") as ScrollFieldConfig["size"] | null) ?? "auto",
      sizing: (host.getAttribute("sizing") as ScrollFieldConfig["sizing"] | null) ?? "hug",
    };
  },
  setup: (host, c) => {
    hosts.set(c, host);
    if (!defaults.has(host)) defaults.set(host, host.getAttribute("value"));
    // A user change moves the live state: reflect the value and the mode onto
    // their attributes and validate the required state after the form sync.
    c.on("change", () => {
      reflectValue(c);
      validate(c);
    });
    c.on("mode", () => void setHostAttr(hostOf(c), "mode", c.getMode()));
    validate(c);
    return () => void hosts.delete(c);
  },
} satisfies ElementSpec<ScrollFieldElementComponent>;

export const scrollFieldElement = defineElement<ScrollFieldElementComponent>(scrollFieldSpec);
export type ScrollFieldSpec = typeof scrollFieldSpec;
/** `<m-scroll-field>` as a ref or a query returns it. */
export type ScrollFieldElement = ElementInstance<ScrollFieldSpec, ScrollFieldElementComponent>;
export type ScrollFieldElementEvents = ElementEvents<ScrollFieldSpec>;

/** Registers `<m-scroll-field>` (or `<prefix-scroll-field>`). */
export const defineScrollField = (options?: DefineOptions): string => scrollFieldElement.define(options);

declare global {
  interface HTMLElementTagNameMap {
    "m-scroll-field": ScrollFieldElement;
  }
}
