// test/components/timepicker/scroll.test.ts
//
// The scroll time picker without a layout: what it builds, what it says, the
// keyboard (m3.material.io time pickers, accessibility) and the values it
// reports. Movement needs a layout: scripts/check-timepicker-scroll.ts.

import { describe, test, expect, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element", "Node", "Event", "MouseEvent",
  "KeyboardEvent", "CustomEvent", "MutationObserver",
]) g[key] = (dom.window as any)[key];
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
(dom.window as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import { createScrollField } from "../../../src/components/timepicker/scroll";
import { createTimePicker } from "../../../src/components/timepicker";

const key = (target: HTMLElement, name: string): void => {
  target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
};

/** A pointer event jsdom has no constructor for, with the fields the session reads. */
const pointer = (type: string, init: { pointerId: number; y: number; time: number }): Event => {
  const event = new dom.window.Event(type, { bubbles: true, cancelable: true }) as unknown as Record<string, unknown>;
  Object.assign(event, { pointerId: init.pointerId, pointerType: "mouse", clientY: init.y, clientX: 10, button: 0, buttons: 1, isPrimary: true });
  Object.defineProperty(event, "timeStamp", { value: init.time });
  return event as unknown as Event;
};
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const field = (over: Partial<Parameters<typeof createScrollField>[0]> = {}) => {
  const picked: Array<[number, boolean]> = [];
  const made = createScrollField({
    prefix: "mtrl", unit: "hour", label: "Hour", values: range(1, 12), value: 7,
    text: value => `${value} o'clock`, allowed: () => true, onSelect: (value, final) => picked.push([value, final]), ...over,
  });
  document.body.replaceChildren(made.element);
  return { ...made, picked, now: () => Number(made.element.getAttribute("aria-valuenow")) };
};

describe("the scroll field", () => {
  test("a drag that loses its capture settles where it is, with no throw", () => {
    const made = field();
    const list = made.element.querySelector(".mtrl-time-picker__scroll-list")!;
    let time = 1000;
    made.element.dispatchEvent(pointer("pointerdown", { pointerId: 7, y: 100, time }));
    for (const y of [92, 84, 76]) {
      time += 8;
      list.dispatchEvent(pointer("pointermove", { pointerId: 7, y, time }));
    }
    const dragged = made.now();
    time += 8;
    list.dispatchEvent(pointer("lostpointercapture", { pointerId: 7, y: 76, time }));
    expect(made.now()).toBe(dragged);
  });

  test("a drag that ends in the hand's pointerup still throws", () => {
    const made = field();
    const list = made.element.querySelector(".mtrl-time-picker__scroll-list")!;
    let time = 1000;
    made.element.dispatchEvent(pointer("pointerdown", { pointerId: 7, y: 100, time }));
    for (const y of [92, 84, 76]) {
      time += 8;
      list.dispatchEvent(pointer("pointermove", { pointerId: 7, y, time }));
    }
    const dragged = made.now();
    time += 8;
    list.dispatchEvent(pointer("pointerup", { pointerId: 7, y: 76, time }));
    expect(made.now()).not.toBe(dragged);
  });

  test("marks the widest value's digit count on the field", () => {
    expect(field().element.getAttribute("data-digits")).toBe("2");
    expect(field({ unit: "minute", values: range(0, 999) }).element.getAttribute("data-digits")).toBe("3");
    expect(field({ unit: "minute", values: range(0, 9000) }).element.getAttribute("data-digits")).toBe("4");
  });

  test("is a named spinbutton that says its value and its bounds", () => {
    const { element } = field();
    expect(element.getAttribute("role")).toBe("spinbutton");
    expect(element.getAttribute("aria-label")).toBe("Hour");
    expect(element.getAttribute("aria-valuemin")).toBe("1");
    expect(element.getAttribute("aria-valuemax")).toBe("12");
    expect(element.getAttribute("aria-valuenow")).toBe("7");
    expect(element.getAttribute("aria-valuetext")).toBe("7 o'clock");
    expect(element.tabIndex).toBe(0);
  });

  test("has five rows whatever the number of values, hidden from assistive technology", () => {
    for (const values of [range(1, 12), range(0, 59), [0, 30]]) {
      const { element } = field({ values, value: values[0] });
      expect(element.querySelectorAll(".mtrl-time-picker__scroll-item").length).toBe(5);
      expect(element.querySelector(".mtrl-time-picker__scroll-list")?.getAttribute("aria-hidden")).toBe("true");
      expect(element.querySelectorAll("[data-selected]").length).toBe(1);
    }
  });

  test("shows the values around the one at the centre, without ends", () => {
    const { element } = field({ value: 12 });
    const shown = [...element.querySelectorAll<HTMLElement>(".mtrl-time-picker__scroll-item")]
      .map(row => [Number(row.style.getPropertyValue("--mtrl-time-picker-offset")), row.textContent] as const)
      .sort((a, b) => a[0] - b[0]);
    expect(shown).toEqual([[-2, "10"], [-1, "11"], [0, "12"], [1, "01"], [2, "02"]]);
  });

  test("keeps the elements of the values that stay in sight", () => {
    const { element, update } = field({ value: 7 });
    const of = (text: string) => [...element.querySelectorAll(".mtrl-time-picker__scroll-item")].find(row => row.textContent === text);
    const eight = of("08");
    update(8);
    expect(of("08")).toBe(eight);
    expect(eight?.hasAttribute("data-selected")).toBe(true);
  });

  test("Down is the next value and Up the previous one, around the ends", () => {
    const { element, now, picked } = field({ value: 12 });
    key(element, "ArrowDown");
    expect(now()).toBe(1);
    key(element, "ArrowUp");
    key(element, "ArrowUp");
    expect(now()).toBe(11);
    expect(picked).toEqual([[1, true], [12, true], [11, true]]);
  });

  test("Page keys move by ten, less than a turn of a short list; Home and End go to the ends", () => {
    const minutes = field({ unit: "minute", values: range(0, 59), value: 55 });
    key(minutes.element, "PageDown");
    expect(minutes.now()).toBe(5);
    key(minutes.element, "PageUp");
    expect(minutes.now()).toBe(55);
    key(minutes.element, "Home");
    expect(minutes.now()).toBe(0);
    key(minutes.element, "End");
    expect(minutes.now()).toBe(59);
    const few = field({ unit: "minute", values: [0, 15, 30, 45], value: 0 });
    key(few.element, "PageDown");
    expect(few.now()).toBe(45);
  });

  test("the keys pass over values that cannot be picked", () => {
    const { element, now } = field({ value: 9, allowed: value => value >= 9 && value <= 11 });
    key(element, "ArrowUp");
    expect(now()).toBe(11);
    key(element, "ArrowDown");
    expect(now()).toBe(9);
    key(element, "Home");
    expect(now()).toBe(9);
    key(element, "End");
    expect(now()).toBe(11);
    expect(element.querySelectorAll("[data-disabled]").length).toBeGreaterThan(0);
  });

  test("digits go to the value they spell, and say when it is whole", () => {
    let whole = 0;
    const { element, now } = field({ onTyped: () => { whole++; } });
    key(element, "1");
    expect([now(), whole]).toEqual([1, 0]);
    key(element, "2");
    expect([now(), whole]).toEqual([12, 1]);
    key(element, "9");
    expect([now(), whole]).toEqual([9, 2]);
  });

  test("a shortcut is left to the browser, and a disabled field keeps its value", () => {
    const { element, now } = field();
    element.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, bubbles: true }));
    expect(now()).toBe(7);
    element.setAttribute("aria-disabled", "true");
    key(element, "ArrowDown");
    key(element, "1");
    expect(now()).toBe(7);
  });
});

describe("the scroll time picker", () => {
  beforeEach(() => { document.body.replaceChildren(); });
  const fields = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>("[role=spinbutton]")];

  test("inline it is part of the page: no dialog, no actions, always open", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, value: "07:46" });
    document.body.append(picker.element);
    expect(picker.element.querySelector("[role=dialog]")).toBeNull();
    expect(picker.element.querySelector(".mtrl-time-picker__confirm")).toBeNull();
    expect(fields(picker.element).map(f => f.getAttribute("aria-label"))).toEqual(["Hour", "Minute"]);
    expect(picker.isOpen()).toBe(true);
    picker.close();
    expect(picker.isOpen()).toBe(true);
  });

  test("inline it commits each choice once", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, value: "07:46" });
    document.body.append(picker.element);
    const changes: string[] = [];
    picker.on("change", () => changes.push(picker.getValue()));
    key(fields(picker.element)[0], "ArrowDown");
    expect(picker.getValue()).toBe("08:46");
    key(fields(picker.element)[1], "ArrowUp");
    expect(changes).toEqual(["08:46", "08:45"]);
  });

  test("a 24 hour picker has hours 00 to 23 and no AM/PM", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, format: "24h", value: "23:59" });
    document.body.append(picker.element);
    key(fields(picker.element)[0], "ArrowDown");
    expect(picker.getValue()).toBe("00:59");
    expect(picker.element.querySelector(".mtrl-time-picker__period")).toBeNull();
  });

  test("a minute step leaves only its minutes", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, minuteStep: 15, value: "07:00" });
    document.body.append(picker.element);
    key(fields(picker.element)[1], "ArrowUp");
    expect(picker.getValue()).toBe("07:45");
  });

  test("an inline dial is a scroll picker: Material has no inline dial", () => {
    const picker = createTimePicker({ type: "dial", inline: true, value: "07:00" });
    document.body.append(picker.element);
    expect(fields(picker.element).length).toBe(2);
  });

  test("Left and Right move between the fields", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, value: "07:00" });
    document.body.append(picker.element);
    const [hour, minute] = fields(picker.element);
    hour.focus();
    key(hour, "ArrowRight");
    expect(document.activeElement).toBe(minute);
    key(minute, "ArrowLeft");
    expect(document.activeElement).toBe(hour);
  });

  test("a whole typed hour moves on to the minutes", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, value: "07:00" });
    document.body.append(picker.element);
    const [hour] = fields(picker.element);
    hour.focus();
    key(hour, "9");
    expect((document.activeElement as HTMLElement).getAttribute("aria-label")).toBe("Minute");
    expect(picker.getValue()).toBe("09:00");
  });

  test("setValue shows the value and fires no change", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, value: "07:00" });
    document.body.append(picker.element);
    let changes = 0;
    picker.on("change", () => changes++);
    picker.setValue("10:30");
    expect(fields(picker.element).map(f => f.getAttribute("aria-valuenow"))).toEqual(["10", "30"]);
    expect(changes).toBe(0);
  });

  test("disabled, nothing can be focused or moved", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, value: "07:00", disabled: true });
    document.body.append(picker.element);
    for (const f of fields(picker.element)) {
      expect(f.tabIndex).toBe(-1);
      expect(f.getAttribute("aria-disabled")).toBe("true");
      key(f, "ArrowDown");
    }
    expect(picker.getValue()).toBe("07:00");
  });

  test("aria-valuemin and aria-valuemax reflect minTime/maxTime and update when another field changes", () => {
    const picker = createTimePicker({ type: "scroll", inline: true, format: "24h", minTime: "07:15", maxTime: "09:30", value: "07:20" });
    document.body.append(picker.element);
    const [hour, minute] = fields(picker.element);
    expect([hour.getAttribute("aria-valuemin"), hour.getAttribute("aria-valuemax")]).toEqual(["7", "9"]);
    expect([minute.getAttribute("aria-valuemin"), minute.getAttribute("aria-valuemax")]).toEqual(["15", "59"]);
    key(hour, "ArrowDown");
    expect([minute.getAttribute("aria-valuemin"), minute.getAttribute("aria-valuemax")]).toEqual(["0", "59"]);
    key(hour, "ArrowDown");
    expect([minute.getAttribute("aria-valuemin"), minute.getAttribute("aria-valuemax")]).toEqual(["0", "30"]);
  });

  test("Space moves focus from Hour to Minute and in a dialog to OK, matching Enter", () => {
    const inline = createTimePicker({ type: "scroll", inline: true, value: "07:20" });
    document.body.append(inline.element);
    const [iHour, iMinute] = fields(inline.element);
    iHour.focus();
    key(iHour, " ");
    expect(document.activeElement?.getAttribute("data-type")).toBe("minute");
    key(iMinute, " ");
    expect(document.activeElement?.getAttribute("data-type")).toBe("minute");

    const dialog = createTimePicker({ type: "scroll", value: "07:20" });
    document.body.append(dialog.element);
    dialog.open();
    const [dHour, dMinute] = fields(dialog.dialogElement);
    dHour.focus();
    key(dHour, " ");
    expect(document.activeElement?.getAttribute("data-type")).toBe("minute");
    key(dMinute, " ");
    expect(document.activeElement?.classList.contains("mtrl-time-picker__confirm")).toBe(true);
  });
});
