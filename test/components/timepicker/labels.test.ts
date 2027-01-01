// test/components/timepicker/labels.test.ts
//
// The time picker's visible words default to today's strings and can be
// replaced from the config.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../../dom-globals";
import createTimePicker, { type TimePickerComponent } from "../../../src/components/timepicker";
import { TIME_PICKER_TYPE } from "../../../src/components/timepicker/types";

let dom: JSDOM;
let pickers: TimePickerComponent[];
let restoreDOM: (() => void) | undefined;

beforeEach(() => {
  dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
  restoreDOM = installGlobals({
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
    CustomEvent: dom.window.CustomEvent, MutationObserver: dom.window.MutationObserver,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: () => {},
    ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
  }, () => dom.window.close());
  pickers = [];
});

afterEach(() => {
  try {
    for (const picker of pickers) picker.destroy();
  } finally {
    restoreDOM?.();
  }
});

const mount = (config: Record<string, unknown> = {}): TimePickerComponent => {
  const picker = createTimePicker(config as never);
  pickers.push(picker);
  document.body.append(picker.element);
  picker.open();
  return picker;
};

const actionText = (picker: TimePickerComponent, part: "cancel" | "confirm") =>
  picker.dialogElement.querySelector(`.mtrl-time-picker__${part} .mtrl-button__text`)!.textContent;
const inputLabels = (picker: TimePickerComponent) =>
  Array.from(picker.dialogElement.querySelectorAll(".mtrl-time-picker__input-label"), el => el.textContent);
const periods = (picker: TimePickerComponent) =>
  [".mtrl-time-picker__period-am", ".mtrl-time-picker__period-pm"]
    .map(selector => picker.dialogElement.querySelector(selector)!.textContent);

describe("time picker labels", () => {
  test("the visible words default to the strings rendered today", () => {
    const picker = mount({ type: TIME_PICKER_TYPE.INPUT, showSeconds: true, value: "10:30:15" });
    expect(actionText(picker, "cancel")).toBe("Cancel");
    expect(actionText(picker, "confirm")).toBe("OK");
    expect(inputLabels(picker)).toEqual(["Hour", "Minute", "Second"]);
    expect(periods(picker)).toEqual(["AM", "PM"]);
  });

  test("every visible word can be replaced", () => {
    const picker = mount({
      type: TIME_PICKER_TYPE.INPUT,
      showSeconds: true,
      value: "10:30:15",
      cancelText: "Vazgeç",
      confirmText: "Tamam",
      hourLabel: "Saat",
      minuteLabel: "Dakika",
      secondLabel: "Saniye",
      amText: "ÖÖ",
      pmText: "ÖS",
    });
    expect(actionText(picker, "cancel")).toBe("Vazgeç");
    expect(actionText(picker, "confirm")).toBe("Tamam");
    expect(inputLabels(picker)).toEqual(["Saat", "Dakika", "Saniye"]);
    expect(periods(picker)).toEqual(["ÖÖ", "ÖS"]);
    expect(picker.dialogElement.querySelector<HTMLInputElement>('[data-type="hour"]')!.getAttribute("aria-label")).toBe("Saat");
    // The choices keep their AM/PM values behind the translated text.
    picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!.click();
    expect(picker.dialogElement.querySelector(".mtrl-time-picker__period-pm")!.getAttribute("aria-checked")).toBe("true");
  });

  test("the dial uses the configured field labels in its accessible names", () => {
    const picker = mount({
      type: TIME_PICKER_TYPE.DIAL,
      showSeconds: true,
      value: "10:30:15",
      hourLabel: "Saat",
      minuteLabel: "Dakika",
      secondLabel: "Saniye",
    });
    const dial = picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__dial-face")!;
    expect(dial.getAttribute("aria-label")).toBe("Saat");
    expect(dial.querySelector('[role="option"]')!.getAttribute("aria-label")).toBe("Saat 12 of 12");
    picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__minutes")!.click();
    expect(dial.getAttribute("aria-label")).toBe("Dakika");
    expect(dial.querySelector('[role="option"]')!.getAttribute("aria-label")).toBe("Dakika 0 of 60");
    picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__seconds")!.click();
    expect(dial.getAttribute("aria-label")).toBe("Saniye");
    expect(dial.querySelector('[role="option"]')!.getAttribute("aria-label")).toBe("Saniye 0");
  });

  test("the dial's default accessible names stay the current strings", () => {
    const picker = mount({ type: TIME_PICKER_TYPE.DIAL, showSeconds: true, value: "10:30:15" });
    const dial = picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__dial-face")!;
    expect(dial.getAttribute("aria-label")).toBe("Hour");
    expect(dial.querySelector('[role="option"]')!.getAttribute("aria-label")).toBe("Hour 12 of 12");
    picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__minutes")!.click();
    expect(dial.getAttribute("aria-label")).toBe("Minute");
    expect(dial.querySelector('[role="option"]')!.getAttribute("aria-label")).toBe("Minute 0 of 60");
    picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__seconds")!.click();
    expect(dial.getAttribute("aria-label")).toBe("Second");
    expect(dial.querySelector('[role="option"]')!.getAttribute("aria-label")).toBe("0 seconds");
  });
});
