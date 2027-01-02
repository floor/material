// test/elements/picker-labels.test.ts
//
// The pickers expose their visible words as attributes on the elements.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { datepickerElement, type DatepickerElement } from "../../src/elements/datepicker";
import { timepickerElement, type TimepickerElement } from "../../src/elements/timepicker";
import { createElementClass } from "../../src/elements/define";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
const previous = new Map<string, PropertyDescriptor | undefined>();
const globals: Record<string, unknown> = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLDialogElement: dom.window.HTMLDialogElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0),
  cancelAnimationFrame: () => {},
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
};
const datepickers: DatepickerElement[] = [];
const timepickers: TimepickerElement[] = [];

beforeAll(() => {
  for (const [name, value] of Object.entries(globals)) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("m-datepicker", createElementClass(datepickerElement.spec));
  dom.window.customElements.define("m-timepicker", createElementClass(timepickerElement.spec));
});

afterEach(async () => {
  for (const host of datepickers.splice(0)) host.component?.destroy();
  for (const host of timepickers.splice(0)) host.component?.destroy();
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  dom.window.close();
});

const datepicker = (attributes: Record<string, string> = {}): DatepickerElement => {
  const host = document.createElement("m-datepicker") as DatepickerElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  document.body.append(host);
  datepickers.push(host);
  return host;
};
const openDatepicker = (attributes: Record<string, string> = {}): { host: DatepickerElement; root: ShadowRoot } => {
  const host = datepicker(attributes);
  host.show();
  return { host, root: host.shadowRoot! };
};
const timepicker = (attributes: Record<string, string> = {}): TimepickerElement => {
  const host = document.createElement("m-timepicker") as TimepickerElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  document.body.append(host);
  timepickers.push(host);
  return host;
};
const typeInto = (input: HTMLInputElement, value: string, event = "input") => {
  input.value = value;
  input.dispatchEvent(new Event(event, { bubbles: true }));
};
const fieldError = (root: ParentNode, entry: "start" | "end") =>
  root.querySelector(`[data-entry="${entry}"]`)!.closest(".mtrl-datepicker__field")!.querySelector(".mtrl-datepicker__error")!.textContent;

const dateWords: Record<string, string> = {
  "cancel-text": "cancel-x",
  "confirm-text": "confirm-x",
  "save-text": "save-x",
  "date-headline-text": "select-date-x",
  "range-headline-text": "select-range-x",
  "date-input-label": "date-x",
  "start-date-input-label": "start-date-x",
  "end-date-input-label": "end-date-x",
  "invalid-date-text": "invalid-date-x ({format})",
  "unselectable-date-text": "unselectable-date-x",
  "range-order-text": "range-order-x",
  "invalid-docked-date-text": "selectable-date-x ({format})",
  "invalid-docked-range-text": "selectable-range-x ({format})",
  "required-date-text": "required-date-x",
  "required-range-text": "required-range-x",
};
const timeWords: Record<string, string> = {
  "cancel-text": "cancel-x",
  "confirm-text": "confirm-x",
  "hour-label": "hour-x",
  "minute-label": "minute-x",
  "second-label": "second-x",
  "am-text": "am-x",
  "pm-text": "pm-x",
};

test("m-datepicker defaults to the current words", () => {
  const modal = openDatepicker({ variant: "modal", "aria-label": "Picker" }).root;
  expect(modal.querySelector(".mtrl-datepicker__cancel")!.textContent).toBe("Cancel");
  expect(modal.querySelector(".mtrl-datepicker__confirm")!.textContent).toBe("OK");
  expect(modal.querySelector(".mtrl-datepicker__headline")!.textContent).toBe("Select date");
  expect(modal.querySelector(".mtrl-datepicker__title")!.textContent).toBe("Select date");

  const range = openDatepicker({ variant: "modal", "selection-mode": "range", "aria-label": "Picker" }).root;
  expect(range.querySelector(".mtrl-datepicker__headline")!.textContent).toBe("Select range");

  const fullscreen = openDatepicker({ variant: "fullscreen", "aria-label": "Picker" }).root;
  expect(fullscreen.querySelector(".mtrl-datepicker__save")!.textContent).toBe("Save");

  const singleInput = openDatepicker({ variant: "modal-input", "aria-label": "Picker" }).root;
  expect(singleInput.querySelector(".mtrl-datepicker__fields .mtrl-datepicker__label")!.textContent).toBe("Date");
  typeInto(singleInput.querySelector<HTMLInputElement>('[data-entry="start"]')!, "02/30/2026");
  expect(fieldError(singleInput, "start")).toBe("Enter a valid date (MM/DD/YYYY).");

  const rangeInput = openDatepicker({ variant: "modal-input", "selection-mode": "range", "aria-label": "Picker" }).root;
  expect(Array.from(rangeInput.querySelectorAll(".mtrl-datepicker__fields .mtrl-datepicker__label"), el => el.textContent))
    .toEqual(["Start date", "End date"]);
});

test("m-datepicker applies every label attribute", () => {
  const modal = openDatepicker({ variant: "modal", "aria-label": "Picker", ...dateWords }).root;
  expect(modal.querySelector(".mtrl-datepicker__cancel")!.textContent).toBe("cancel-x");
  expect(modal.querySelector(".mtrl-datepicker__confirm")!.textContent).toBe("confirm-x");
  expect(modal.querySelector(".mtrl-datepicker__headline")!.textContent).toBe("select-date-x");

  const range = openDatepicker({ variant: "modal", "selection-mode": "range", "aria-label": "Picker", ...dateWords }).root;
  expect(range.querySelector(".mtrl-datepicker__headline")!.textContent).toBe("select-range-x");

  const fullscreen = openDatepicker({ variant: "fullscreen", "aria-label": "Picker", ...dateWords }).root;
  expect(fullscreen.querySelector(".mtrl-datepicker__save")!.textContent).toBe("save-x");

  const singleInput = openDatepicker({ variant: "modal-input", "aria-label": "Picker", ...dateWords }).root;
  expect(singleInput.querySelector(".mtrl-datepicker__fields .mtrl-datepicker__label")!.textContent).toBe("date-x");
  const start = singleInput.querySelector<HTMLInputElement>('[data-entry="start"]')!;
  typeInto(start, "02/30/2026");
  expect(fieldError(singleInput, "start")).toBe("invalid-date-x (MM/DD/YYYY)");

  const rangeInput = openDatepicker({
    variant: "modal-input", "selection-mode": "range", "aria-label": "Picker", ...dateWords,
  }).root;
  expect(Array.from(rangeInput.querySelectorAll(".mtrl-datepicker__fields .mtrl-datepicker__label"), el => el.textContent))
    .toEqual(["start-date-x", "end-date-x"]);
  const startInput = rangeInput.querySelector<HTMLInputElement>('[data-entry="start"]')!;
  const endInput = rangeInput.querySelector<HTMLInputElement>('[data-entry="end"]')!;
  typeInto(startInput, "09/20/2026");
  typeInto(endInput, "09/10/2026");
  expect(fieldError(rangeInput, "end")).toBe("range-order-x");

  const bounded = openDatepicker({
    variant: "modal-input", min: "2026-09-01", "aria-label": "Picker", ...dateWords,
  }).root;
  typeInto(bounded.querySelector<HTMLInputElement>('[data-entry="start"]')!, "08/01/2026");
  expect(fieldError(bounded, "start")).toBe("unselectable-date-x");

  const dockedSingle = openDatepicker({
    variant: "docked", value: "2026-09-15", ...dateWords,
  });
  typeInto(dockedSingle.host.component!.input, "bad", "change");
  expect(dockedSingle.root.querySelector(".mtrl-datepicker__error")!.textContent).toBe("selectable-date-x (MM/DD/YYYY)");

  const dockedRange = openDatepicker({
    variant: "docked", "selection-mode": "range", value: "2026-09-10/2026-09-15", ...dateWords,
  });
  typeInto(dockedRange.host.component!.input, "bad", "change");
  expect(dockedRange.root.querySelector(".mtrl-datepicker__error")!.textContent).toBe("selectable-range-x (MM/DD/YYYY)");

  const requiredSingle = openDatepicker({ variant: "docked", required: "", ...dateWords });
  expect(requiredSingle.host.component!.reportValidity()).toBe(false);
  expect(requiredSingle.root.querySelector(".mtrl-datepicker__error")!.textContent).toBe("required-date-x");

  const requiredRange = openDatepicker({ variant: "docked", required: "", "selection-mode": "range", ...dateWords });
  expect(requiredRange.host.component!.reportValidity()).toBe(false);
  expect(requiredRange.root.querySelector(".mtrl-datepicker__error")!.textContent).toBe("required-range-x");
});

test("m-timepicker defaults to the current words", () => {
  const host = timepicker({ type: "input", format: "12h", "show-seconds": "" });
  host.show();
  const dialog = host.component!.picker.dialogElement;
  expect(dialog.querySelector(".mtrl-time-picker__cancel .mtrl-button__text")!.textContent).toBe("Cancel");
  expect(dialog.querySelector(".mtrl-time-picker__confirm .mtrl-button__text")!.textContent).toBe("OK");
  expect(Array.from(dialog.querySelectorAll(".mtrl-time-picker__input-label"), el => el.textContent))
    .toEqual(["Hour", "Minute", "Second"]);
  expect(Array.from([".mtrl-time-picker__period-am", ".mtrl-time-picker__period-pm"], selector => dialog.querySelector(selector)!.textContent))
    .toEqual(["AM", "PM"]);
});

test("the elements take spoken phrases from app defaults before creation", () => {
  setComponentDefaults("datepicker", { chooseDateLabel: "Pick a day" });
  setComponentDefaults("time-picker", { timeGroupLabel: "Clock", hour12SelectorLabel: n => `Hour ${n}` });
  try {
    const date = datepicker();
    expect(date.component!.element.querySelector('[data-action="open"]')!.getAttribute("aria-label")).toBe("Pick a day");
    const time = timepicker({ value: "10:30" });
    time.show();
    const dialog = time.component!.picker.dialogElement;
    expect(dialog.querySelector(".mtrl-time-picker__selectors")!.getAttribute("aria-label")).toBe("Clock");
    expect(dialog.querySelector('[data-type="hour"]')!.getAttribute("aria-label")).toBe("Hour 10");
  } finally {
    clearGlobalDefaults();
  }
});

test("m-timepicker uses the locale when format changes from 24h to 12h", () => {
  const host = timepicker({ locale: "zh-CN", format: "24h", value: "16:30" });
  host.show();
  expect(host.component!.picker.dialogElement.querySelector(".mtrl-time-picker__period")).toBeNull();
  host.setAttribute("format", "12h");
  const dialog = host.component!.picker.dialogElement;
  expect(dialog.querySelector(".mtrl-time-picker__period-am")!.textContent).toBe("上午");
  expect(dialog.querySelector(".mtrl-time-picker__period-pm")!.textContent).toBe("下午");
});

test("m-timepicker reads the locale and an explicit period override", () => {
  const host = timepicker({ locale: "zh-CN", "pm-text": "Late" });
  host.show();
  const dialog = host.component!.picker.dialogElement;
  expect(dialog.querySelector(".mtrl-time-picker__period-am")!.textContent).toBe("上午");
  expect(dialog.querySelector(".mtrl-time-picker__period-pm")!.textContent).toBe("Late");
});

test("m-timepicker applies every label attribute", () => {
  const host = timepicker({ type: "input", format: "12h", "show-seconds": "", ...timeWords });
  host.show();
  const dialog = host.component!.picker.dialogElement;
  expect(dialog.querySelector(".mtrl-time-picker__cancel .mtrl-button__text")!.textContent).toBe("cancel-x");
  expect(dialog.querySelector(".mtrl-time-picker__confirm .mtrl-button__text")!.textContent).toBe("confirm-x");
  expect(Array.from(dialog.querySelectorAll(".mtrl-time-picker__input-label"), el => el.textContent))
    .toEqual(["hour-x", "minute-x", "second-x"]);
  expect(Array.from([".mtrl-time-picker__period-am", ".mtrl-time-picker__period-pm"], selector => dialog.querySelector(selector)!.textContent))
    .toEqual(["am-x", "pm-x"]);
});
