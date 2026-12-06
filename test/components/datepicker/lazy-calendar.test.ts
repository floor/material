// test/components/datepicker/lazy-calendar.test.ts
//
// The default entry builds its calendar on the first open, not at creation.
// Before that the dialog is empty; the calendar API and the setters work on
// the state; the first open paints the calendar with its title and name.
import { installGlobals } from "../../dom-globals";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createDatePicker, { type DatePickerComponent } from "../../../src/components/datepicker";

let dom: JSDOM;
let instances: DatePickerComponent[];
let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
  restoreDOM = installGlobals({
    window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
    Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  }, () => dom.window.close());
  instances = [];
});
afterEach(() => {
  try {
    for (const picker of instances) picker.destroy();
  } finally {
    restoreDOM?.();
  }
});
const mount = (config = {}) => {
  const picker = createDatePicker(config);
  instances.push(picker);
  document.body.append(picker.element);
  return picker;
};
const dialogOf = (picker: DatePickerComponent) => picker.element.querySelector("dialog")!;

describe("datepicker: the calendar is built on the first open", () => {
  test("creation builds no calendar: the dialog holds only the live region", () => {
    const picker = mount({ variant: "docked" });
    expect(dialogOf(picker).children.length).toBe(1);
    expect(dialogOf(picker).firstElementChild?.getAttribute("aria-live")).toBe("polite");
    expect(picker.element.querySelector('[data-date]')).toBeNull();
  });

  test("the live region exists before the first open and is the same node after it", () => {
    const picker = mount({ variant: "docked" });
    const live = dialogOf(picker).querySelector('[aria-live="polite"]');
    picker.open();
    expect(dialogOf(picker).querySelector('[aria-live="polite"]')).toBe(live);
    expect(live?.textContent).not.toBe("");
  });

  test("the calendar API and setters work before the first open and show on open", () => {
    const picker = mount({ variant: "docked" });
    picker.setMinDate("2026-07-10");
    picker.calendar.goToDate("2026-07-15");
    expect(picker.calendar.getCurrentView()).toBe("day");
    expect(dialogOf(picker).querySelector('[data-date]')).toBeNull();
    picker.open();
    expect(dialogOf(picker).querySelector('[data-date="2026-07-15"]')).not.toBeNull();
    expect(dialogOf(picker).querySelector<HTMLButtonElement>('[data-date="2026-07-09"]')?.disabled).toBe(true);
  });

  test("the first open focuses the current day", () => {
    const picker = mount({ variant: "docked" });
    picker.calendar.goToDate("2026-07-15");
    picker.open();
    const current = dialogOf(picker).querySelector<HTMLElement>('[data-date="2026-07-15"]');
    expect(current?.getAttribute("tabindex")).toBe("0");
    expect(document.activeElement).toBe(current);
  });

  test("destroy before the first open keeps the calendar unbuilt and the picker closed", () => {
    const picker = mount({ variant: "docked" });
    picker.destroy();
    picker.open();
    expect(picker.isOpen()).toBe(false);
    expect(dialogOf(picker).querySelector('[data-date]')).toBeNull();
  });

  test("destroy after the first open closes the picker without throwing", () => {
    const picker = mount({ variant: "docked" });
    picker.open();
    expect(dialogOf(picker).querySelector('[data-date]')).not.toBeNull();
    expect(() => picker.destroy()).not.toThrow();
    expect(picker.isOpen()).toBe(false);
  });

  test("a modal dialog is named by its calendar title once it is open", () => {
    const picker = mount({ variant: "modal" });
    expect(dialogOf(picker).getAttribute("aria-label")).toBe("Select date");
    picker.open();
    const title = dialogOf(picker).querySelector<HTMLElement>('[id$="-title"]');
    expect(title).not.toBeNull();
    expect(dialogOf(picker).getAttribute("aria-labelledby")).toBe(title!.id);
    expect(dialogOf(picker).hasAttribute("aria-label")).toBe(false);
  });
});
