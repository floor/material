import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../dom-globals";
import { createScrollField } from "../../../src/components/scroll-field";

let dom: JSDOM;
const GLOBALS = ["window", "document", "HTMLElement", "HTMLInputElement", "CustomEvent", "KeyboardEvent", "PointerEvent", "Event"] as const;
let saved: ReturnType<typeof snapshotGlobals>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM("<!DOCTYPE html><body></body>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    CustomEvent: dom.window.CustomEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    PointerEvent: dom.window.MouseEvent,
    Event: dom.window.Event,
  });
  dom.window.requestAnimationFrame = () => 1;
  dom.window.cancelAnimationFrame = () => {};
});

afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

describe("createScrollField", () => {
  test("initializes value, falls back to first item when out of range, and ignores invalid setValue", () => {
    const sf = createScrollField({ values: [1, 2, 3], value: 99 });
    document.body.append(sf.element);
    expect(sf.getValue()).toBe(1);
    expect(sf.getValues()).toEqual([1, 2, 3]);
    sf.setValue(42);
    expect(sf.getValue()).toBe(1);
    sf.setValue(3);
    expect(sf.getValue()).toBe(3);
    expect(sf.getIndex()).toBe(2);
    sf.destroy();
  });

  test("setValues preserves matching value or falls back to first", () => {
    const sf = createScrollField({ values: ["Jan", "Feb", "Mar"], value: "Feb" });
    document.body.append(sf.element);
    sf.setValues(["Feb", "Apr", "Jun"]);
    expect(sf.getValue()).toBe("Feb");
    sf.setValues(["Oct", "Nov", "Dec"]);
    expect(sf.getValue()).toBe("Oct");
    sf.destroy();
  });

  test("keyboard stepping respects loop, finite bounds, and disabled items", () => {
    const finite = createScrollField({
      values: [10, { value: 11, disabled: true }, 12],
      value: 10,
      loop: false,
    });
    document.body.append(finite.element);
    finite.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(finite.getValue()).toBe(10);
    finite.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(finite.getValue()).toBe(12);
    finite.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(finite.getValue()).toBe(12);
    finite.destroy();

    const looped = createScrollField({ values: [1, 2, 3], value: 3, loop: true });
    document.body.append(looped.element);
    looped.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(looped.getValue()).toBe(1);
    looped.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(looped.getValue()).toBe(3);
    looped.destroy();
  });

  test("typed digit falls back to latest key when pair is out of range", () => {
    const sf = createScrollField({ values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], value: 7 });
    document.body.append(sf.element);
    sf.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "1", bubbles: true }));
    expect(sf.getValue()).toBe(1);
    sf.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "3", bubbles: true }));
    expect(sf.getValue()).toBe(3);
    sf.destroy();
  });

  test("emits input/change via callbacks without leaking bubbling DOM events to document", () => {
    const seen: string[] = [];
    let leaked = 0;
    document.addEventListener("input", () => { leaked++; });
    document.addEventListener("change", () => { leaked++; });
    const sf = createScrollField({
      values: [1, 2, 3],
      value: 1,
      onInput: (d) => seen.push(`in:${d.value}`),
      onChange: (d) => seen.push(`ch:${d.value}`),
    });
    document.body.append(sf.element);
    sf.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(seen).toEqual(["in:2", "ch:2"]);
    expect(leaked).toBe(0);
    sf.destroy();
  });

  test("stop(true) at rest does not emit a spurious change", () => {
    let changes = 0;
    const sf = createScrollField({
      values: [1, 2, 3],
      value: 2,
      onChange: () => { changes++; },
    });
    document.body.append(sf.element);
    sf.stop(true);
    expect(changes).toBe(0);
    sf.destroy();
  });

  test("mode toggle swaps to input, validates invalid text with alert, and Escape exits", () => {
    const sf = createScrollField({ values: ["L", "mL", "oz"], value: "L" });
    document.body.append(sf.element);
    sf.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(sf.getMode()).toBe("input");
    sf.inputElement.value = "bad";
    sf.inputElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(sf.fieldElement.getAttribute("aria-invalid")).toBe("true");
    expect(sf.element.querySelector('[role="alert"]')?.hasAttribute("hidden")).toBe(false);
    sf.inputElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(sf.getMode()).toBe("scroll");
    sf.destroy();
  });

  test("destroy removes root from document and unsubscribes handlers", () => {
    let changes = 0;
    const sf = createScrollField({ values: [1, 2, 3], value: 1 });
    const off = sf.on("change", () => { changes++; });
    document.body.append(sf.element);
    off();
    sf.fieldElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(changes).toBe(0);
    sf.destroy();
    expect(sf.element.isConnected).toBe(false);
  });
});
