// src/elements/timepicker.ts
/**
 * `<m-timepicker>`: the time picker as a form-associated custom element.
 *
 * The factory renders no field of its own, only its modal dialog, so the
 * element shows nothing until it opens: an app opens it from its own control
 * with `show()` or the `open` attribute (a `<label for>` pointing at it opens
 * it too), and shows the value where it likes. The dialog is a native
 * `<dialog>` in the element's shadow root shown with `showModal()`: the page
 * outside is inert, and focus goes back to whatever opened it.
 *
 * The value is a 24-hour time, `HH:MM`, or `HH:MM:SS` when `step` is under a
 * minute, as on `<input type=time>`; empty is `""`. An empty dialog opens with
 * the current time as a draft until OK commits it.
 *
 * The dial edits a draft: `input` is dispatched with `{ value, draftValue }`
 * as it moves, and OK commits it, dispatching `change` with `{ value }` when
 * the time differs and `confirm` with `{ value }` on every OK. Cancel, Escape
 * and the backdrop discard the draft. `open`
 * reflects the dialog's state, as on `<dialog open>`; `open` and `close` are
 * dispatched as it opens and closes (not when the attribute is what changed).
 *
 * `step` is in seconds, as on `<input type=time>`: under a minute it shows
 * seconds and is their step (`secondStep`); from a minute up it is the
 * minute step (`minuteStep`), rounded to whole minutes, which is the finest
 * the dial has. `show-seconds` shows seconds whatever the step, so a 5- or
 * 15-minute step can go with them; the value is then `HH:MM:SS`. `min` and
 * `max` are the factory's `minTime` and `maxTime`. Those four and `name` have
 * no setter: changing one recreates the picker, keeping the value. `disabled` is the factory's: it does not open. The
 * element reports `required` itself, as `valueMissing`.
 *
 * `type="scroll"` is M3 Expressive's scroll picker. `inline` shows a scroll or
 * input picker in the page instead of a dialog: there is no OK, so each choice
 * dispatches `input` and then `change`.
 *
 * Parts: `time-picker`, `dialog`, `title`, `selectors`, `hours`, `minutes`, `period`, `dial`,
 * `dial-handle`, `actions`, `cancel`, `confirm`, among others.
 *
 * @module elements
 */

import { compat } from "../compat/hooks";
import { buildTimePicker } from "../components/timepicker/timepicker";
import {
  TIME_FORMAT, TIME_PICKER_ORIENTATION, TIME_PICKER_TYPE,
  type TimePickerComponent, type TimePickerConfig, type TimePickerEvents, type TimePickerInputEvent, type TimePickerValueEvent,
} from "../components/timepicker/types";
import { createEmitter, type EventCallback } from "../core/state/emitter";
import { defineElement, type DefineOptions, type ElementHost, type ElementInstance, type ElementSpec } from "./define";
import { PREFIX } from "../core/config";

/** The time picker as the element sees it: its value can be empty. */
export interface TimepickerElementComponent {
  element: HTMLElement;
  picker: TimePickerComponent;
  /** The committed time, or "" before one is set or confirmed. */
  getValue: () => string;
  setValue: (value: string) => void;
  /** Opens the dialog, unless the picker is disabled. */
  show: () => void;
  /** Closes the dialog without committing. */
  close: () => void;
  isOpen: () => boolean;
  required: boolean;
  /** Subscribes to the time picker's events, which carry the element's possibly empty value. */
  on: <K extends keyof TimePickerEvents>(event: K, handler: TimePickerEvents[K]) => void;
  off: <K extends keyof TimePickerEvents>(event: K, handler: TimePickerEvents[K]) => void;
  destroy: () => void;
}

interface TimepickerElementConfig extends TimePickerConfig {
  step?: number;
  required?: boolean;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** `step` in seconds to the dial's steps. */
const steps = (step: number | undefined): Partial<TimePickerConfig> => {
  if (!step || step <= 0) return {};
  if (step < 60) return { showSeconds: true, secondStep: Math.round(step) || 1 };
  return { minuteStep: Math.round(step / 60) };
};

/**
 * The factory keeps the draft and the committed time, but always
 * holds a time: the element adds only whether its value is empty, as
 * `<input type=time>`'s can be. The first OK fills it, with a `change` even
 * when the factory's committed time did not move.
 */
const create = (config: TimepickerElementConfig): TimepickerElementComponent => {
  const { step, required, value, ...rest } = config;
  const initial = value && TIME.test(value) ? value : "";
  const host = { empty: !initial };
  const picker = buildTimePicker({ ...rest, ...steps(step), value: initial || undefined }, host);
  const changes = createEmitter();
  const onChange = (event: TimePickerValueEvent): void => {
    validate(component);
    changes.emit("change", event);
  };
  const onInput = (event: TimePickerInputEvent): void => {
    validate(component);
    changes.emit("input", { value: host.empty ? "" : event.value, draftValue: event.draftValue });
  };
  picker.on("change", onChange);
  picker.on("input", onInput);

  const component: TimepickerElementComponent = {
    element: picker.element,
    picker,
    getValue: () => (host.empty ? "" : picker.getValue()),
    setValue: (next) => {
      if (next && TIME.test(next)) {
        host.empty = false;
        picker.setValue(next);
      } else {
        host.empty = true;
      }
    },
    show: () => void picker.open(),
    close: () => void picker.close(),
    isOpen: picker.isOpen,
    required: !!required,
    // `change` and `input` use the element's possibly empty committed value.
    on: (event, handler) => void (event === "change" || event === "input" ? changes.on(event, handler as EventCallback) : picker.on(event, handler)),
    off: (event, handler) => void (event === "change" || event === "input" ? changes.off(event, handler as EventCallback) : picker.off(event, handler)),
    destroy: () => {
      picker.off("change", onChange);
      picker.off("input", onInput);
      changes.clear();
      picker.destroy();
    },
  };
  return component;
};

const hosts = new WeakMap<TimepickerElementComponent, ElementHost<TimepickerElementComponent>>();

let missing: string | null = null;
/** The browser's own message for a required time left empty. */
const valueMissingMessage = (): string =>
  (missing ??= Object.assign(document.createElement("input"), { type: "time", required: true }).validationMessage ||
    "Please fill out this field.");

const validate = (c: TimepickerElementComponent): void => {
  const internals = hosts.get(c)?.internals;
  if (!internals) return;
  if (c.required && !c.getValue()) internals.setValidity({ valueMissing: true }, valueMissingMessage());
  else internals.setValidity({});
};

const setValue = (c: TimepickerElementComponent, value: unknown): void => {
  c.setValue(value === null || value === undefined ? "" : String(value));
  validate(c);
};

const setDisabled = (c: TimepickerElementComponent, disabled: boolean): void =>
  void (disabled ? c.picker.disable() : c.picker.enable());

/** Opens or closes the dialog; `open` then says whether it did (a disabled picker stays closed). */
const setOpen = (c: TimepickerElementComponent, open: boolean, host: HTMLElement): void => {
  if (open) c.show();
  else c.close();
  // Inline, it is always shown and `open` is the author's.
  if (!host.hasAttribute("inline")) host.toggleAttribute("open", c.isOpen());
};

const registeredDialMotion = new WeakSet<Document>();

const registerDialMotion = (host: HTMLElement): void => {
  const document = host.ownerDocument;
  const view = document.defaultView as (Window & typeof globalThis) | null;
  if (!view?.CSS?.registerProperty || registeredDialMotion.has(document)) return;

  // The element tag prefix is separate from the component CSS namespace.
  for (const [part, syntax, initialValue] of [
    ["angle", "<angle>", "0deg"],
    ["radius", "<length>", "101px"],
  ]) {
    try {
      view.CSS.registerProperty({ name: `--${PREFIX}-time-picker-${part}`, syntax, initialValue, inherits: true });
    } catch (error) {
      if (!(error instanceof view.DOMException) || error.name !== "InvalidModificationError") throw error;
    }
  }
  registeredDialMotion.add(document);
};

const timepickerSpec = {
  name: "timepicker",
  configName: "time-picker",
  create: (config) => create(config as TimepickerElementConfig),
  styles: ["progress", "button", "icon-button", "timepicker"],
  // The dialog opens in the top layer, so its wrapper needs no box in normal flow.
  get hostStyles() { return `:host{display:contents}:host(:not([inline]))>.${PREFIX}-time-picker{display:contents}`; },
  attributes: {
    // The default value; not called once the element is dirty.
    value: { type: "string", config: "value", update: (c, v) => setValue(c, v) },
    format: {
      type: "string",
      config: "format",
      update: (c, v) => void c.picker.setFormat(v === "24h" ? TIME_FORMAT.MILITARY : TIME_FORMAT.AMPM),
    },
    type: {
      type: "string",
      config: "type",
      update: (c, v) => void c.picker.setType(v === "input" ? TIME_PICKER_TYPE.INPUT : v === "scroll" ? TIME_PICKER_TYPE.SCROLL : TIME_PICKER_TYPE.DIAL),
    },
    orientation: {
      type: "string",
      config: "orientation",
      update: (c, v) =>
        void c.picker.setOrientation(v === "horizontal" ? TIME_PICKER_ORIENTATION.HORIZONTAL : TIME_PICKER_ORIENTATION.VERTICAL),
    },
    "dial-spring": {
      type: "string",
      config: "dialSpring",
      update: (c, v) => {
        const dialog = c.picker.dialogElement;
        dialog.toggleAttribute("data-default-dial-spring", v === "default-spatial");
        dialog.toggleAttribute("data-fast-dial-spring", v === "fast-spatial");
        compat?.dialOption(dialog, v === null ? null : String(v));
      },
    },
    // The factory's limits, steps and seconds are read once: a change recreates it.
    min: { type: "string", config: "minTime" },
    max: { type: "string", config: "maxTime" },
    step: { type: "number", config: "step" },
    "show-seconds": { type: "boolean", config: "showSeconds" },
    locale: { type: "string", config: "locale" },
    // In the page instead of a dialog. Read once as well.
    inline: { type: "boolean", config: "inline" },
    // The dial's visual style: expressive by default, baseline as the labelled opt-in. Read once.
    variant: { type: "string", config: "variant" },
    label: { type: "string", config: "title", update: (c, v) => void c.picker.setTitle(v === null ? "" : String(v)) },
    "aria-label": { type: "string", config: "ariaLabel", update: (c, v) => void c.picker.setAriaLabel(v === null ? "" : String(v)) },
    // Visible words, read when the picker is created.
    "cancel-text": { type: "string", config: "cancelText" },
    "confirm-text": { type: "string", config: "confirmText" },
    "hour-label": { type: "string", config: "hourLabel" },
    "minute-label": { type: "string", config: "minuteLabel" },
    "second-label": { type: "string", config: "secondLabel" },
    "am-text": { type: "string", config: "amText" },
    "pm-text": { type: "string", config: "pmText" },
    required: {
      type: "boolean",
      config: "required",
      global: false,
      update: (c, v) => {
        c.required = !!v;
        validate(c);
      },
    },
    disabled: { type: "boolean", config: "disabled", update: (c, v) => setDisabled(c, !!v) },
    open: { type: "boolean", update: (c, v, host) => setOpen(c, !!v, host) },
  },
  properties: {
    value: { get: (c): string => c.getValue(), set: setValue },
  },
  model: "value" as const,
  methods: ["show", "close"] as const,
  events: {
    change: { detail: (payload) => ({ value: (payload as TimePickerValueEvent).value }) },
    // The wrapper may still be empty while the picker edits a draft.
    input: { detail: (payload) => ({ value: (payload as TimePickerInputEvent).value, draftValue: (payload as TimePickerInputEvent).draftValue }) },
    confirm: { detail: (payload) => ({ value: (payload as TimePickerValueEvent).value }) },
    open: { detail: () => null, state: true },
    close: { detail: () => null, state: true },
  },
  form: {
    value: (c) => c.getValue(),
    events: ["change"],
    activate: (c) => c.show(),
    state: (c) => c.getValue(),
    restore: (c, state) => setValue(c, state),
    disable: (c, disabled) => setDisabled(c, disabled),
  },
  setup: (host, c) => {
    registerDialMotion(host);
    hosts.set(c, host);
    validate(c);
    // `open` reflects the dialog's state, as on <dialog>.
    const reflect = (): void => void host.toggleAttribute("open", c.isOpen());
    c.on("open", reflect);
    c.on("close", reflect);
    // The input mode's native `input` events are composed and would reach the
    // host beside the element's own `input`, which carries the time.
    const stop = (event: Event): void => event.stopPropagation();
    c.element.addEventListener("input", stop);
    if (host.hasAttribute("open")) setOpen(c, true, host);
    return () => {
      c.off("open", reflect);
      c.off("close", reflect);
      c.element.removeEventListener("input", stop);
    };
  },
} satisfies ElementSpec<TimepickerElementComponent>;

export const timepickerElement = defineElement<TimepickerElementComponent>(timepickerSpec);
export type TimepickerSpec = typeof timepickerSpec;
/** `<m-timepicker>` as a ref or a query returns it. */
export type TimepickerElement = ElementInstance<TimepickerSpec, TimepickerElementComponent>;

/** Registers `<m-timepicker>` (or `<prefix-timepicker>`). */
export const defineTimepicker = (options?: DefineOptions): string => timepickerElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-timepicker": TimepickerElement;
  }
}
