// test/components/scroll-field/scroll-field.test.ts
import { describe, test, expect, beforeEach, afterAll } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement",
  "HTMLDivElement", "Element", "Node", "Event",
  "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver",
]) {
  g[key] = (dom.window as unknown as Record<string, unknown>)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);

import { createScrollField, type ScrollFieldConfig, type ScrollFieldComponent } from "../../../src/components/scroll-field";
import { createElementClass } from "../../../src/elements/define";
import { scrollFieldElement, type ScrollFieldElement } from "../../../src/elements/scroll-field";

const mount = (config: ScrollFieldConfig): ScrollFieldComponent => {
  const sf = createScrollField(config);
  document.body.append(sf.element);
  return sf;
};

const key = (target: Element, k: string) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
};

beforeEach(() => {
  document.body.innerHTML = "";
});

afterAll(() => {
  dom.window.close();
});

test("the element can reset a keyboard step without interrupting an equal step or a drag", async () => {
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-scroll-field", createElementClass(scrollFieldElement.spec));
  const field = document.createElement("test-scroll-field") as ScrollFieldElement;
  field.setAttribute("values", "1,2,3");
  field.setAttribute("value", "1");
  document.body.append(field);
  await Promise.resolve();
  const container = field.shadowRoot!.querySelector('[role="spinbutton"]')!;
  const selected = () => field.shadowRoot!.querySelector("[data-selected]")?.textContent;
  const changes: unknown[] = [];
  field.addEventListener("change", () => {
    changes.push(field.value);
    field.value = changes.length === 1 ? 1 : field.value;
  });
  key(container, "ArrowDown");
  const reset = [field.value, field.getAttribute("value"), selected()];
  field.setValue(1, { force: true });
  key(container, "ArrowDown");
  expect(field.value).toBe(2);
  expect(selected()).toBe("1");
  const deadline = Date.now() + 2000;
  const settled = () => field.shadowRoot!.querySelector<HTMLElement>("[data-selected]")?.style.transform === "translate3d(0, 0.00px, 0)";
  while ((selected() !== "2" || !settled()) && Date.now() < deadline) {
    await new Promise<void>(resolve => dom.window.requestAnimationFrame(() => resolve()));
  }
  expect(selected()).toBe("2");
  expect(settled()).toBe(true);
  expect(changes).toEqual([2, 2]);
  const pointer = (type: string, clientY: number) => {
    const event = new MouseEvent(type, { bubbles: true, button: 0, buttons: 1, clientY });
    Object.defineProperties(event, {
      isPrimary: { value: true },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    container.dispatchEvent(event);
  };
  pointer("pointerdown", 100);
  pointer("pointermove", 90);
  expect(field.isMoving()).toBe(true);
  field.value = 3;
  expect(field.value).toBe(2);
  field.remove();
  expect(reset).toEqual([1, "1", "1"]);
});

describe("createScrollField", () => {
  test("measures the mounted pitch on the first press before resize delivery", () => {
    const sf = createScrollField({ values: [0, 1, 2], value: 1 });
    const container = sf.element.querySelector(".mtrl-scroll-field__container")!;
    const win = sf.element.ownerDocument.defaultView!;
    const getComputedStyle = win.getComputedStyle;
    const pitches: string[] = [];
    win.getComputedStyle = (element, pseudo) => {
      const style = getComputedStyle.call(win, element, pseudo);
      if (element === sf.element) {
        const getPropertyValue = style.getPropertyValue.bind(style);
        style.getPropertyValue = (property) => {
          const value = getPropertyValue(property);
          if (property === "--mtrl-scroll-field-pitch") pitches.push(value);
          return value;
        };
      }
      return style;
    };

    try {
      sf.element.style.setProperty("--mtrl-scroll-field-pitch", "60px");
      document.body.append(sf.element);
      const event = new MouseEvent("pointerdown", { bubbles: true, button: 0 });
      Object.defineProperties(event, {
        isPrimary: { value: true },
        pointerId: { value: 1 },
        pointerType: { value: "mouse" },
      });
      container.dispatchEvent(event);
      expect(pitches).toContain("60px");
    } finally {
      win.getComputedStyle = getComputedStyle;
      sf.destroy();
    }
  });

  test("a forced value replaces a pending keyboard step before text editing", () => {
    const sf = mount({
      values: Array.from({ length: 24 }, (_, i) => i),
      value: 0, loop: true, format: value => String(value).padStart(2, "0"),
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container")!;
    const input = sf.element.querySelector("input")!;
    try {
      // All three calls run before the first animation frame.
      key(container, "ArrowDown");
      let changes = 0;
      sf.element.addEventListener("change", () => changes++);
      sf.setIndex(9, { force: true });
      key(container, "Enter");
      expect(input.value).toBe("09");
      expect(sf.getValue()).toBe(9);
      expect(changes).toBe(0);
    } finally {
      sf.destroy();
    }
  });

  test("options, sizes, sizing, label, disabled, and error state", () => {
    const sf = mount({
      label: "Volume",
      ariaLabel: "Audio volume",
      values: [0, 0.5, 1.0, 1.5],
      value: 0.5,
      size: "medium",
      sizing: "fill",
      class: "custom-sf",
      format: (v) => Number(v).toFixed(1),
      text: (v) => `${v} liters`,
    });

    expect(sf.element.classList.contains("mtrl-scroll-field")).toBe(true);
    expect(sf.element.classList.contains("mtrl-scroll-field--medium")).toBe(true);
    expect(sf.element.classList.contains("mtrl-scroll-field--fill")).toBe(true);
    expect(sf.element.classList.contains("custom-sf")).toBe(true);
    expect(sf.element.querySelector(".mtrl-scroll-field__field-label")?.textContent).toBe("Volume");

    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    expect(container.getAttribute("role")).toBe("spinbutton");
    expect(container.getAttribute("aria-label")).toBe("Audio volume");
    expect(container.getAttribute("aria-valuenow")).toBe("0.5");
    expect(container.getAttribute("aria-valuetext")).toBe("0.5 liters");
    expect(container.getAttribute("aria-valuemin")).toBe("0");
    expect(container.getAttribute("aria-valuemax")).toBe("1.5");
    expect(sf.getValue()).toBe(0.5);
    expect(sf.getIndex()).toBe(1);

    sf.setError("Out of range");
    expect(sf.element.classList.contains("mtrl-scroll-field--error")).toBe(true);
    expect(container.getAttribute("aria-invalid")).toBe("true");
    expect(sf.element.querySelector(".mtrl-scroll-field__error-text")?.textContent).toBe("Out of range");

    sf.setError(false);
    expect(sf.element.classList.contains("mtrl-scroll-field--error")).toBe(false);
    expect(container.getAttribute("aria-invalid")).toBe("false");

    sf.setDisabled(true);
    expect(sf.isDisabled()).toBe(true);
    expect(sf.element.classList.contains("mtrl-scroll-field--disabled")).toBe(true);
    expect(container.getAttribute("aria-disabled")).toBe("true");
    expect(container.tabIndex).toBe(-1);

    sf.destroy();
  });

  test("values, setValue, setIndex, setValues, and bounded DOM virtualization", () => {
    const sf = mount({
      values: Array.from({ length: 100 }, (_, i) => i),
      value: 50,
    });

    expect(sf.getValue()).toBe(50);
    expect(sf.element.querySelectorAll(".mtrl-scroll-field__item").length).toBeLessThanOrEqual(7);

    sf.setValue(75, { force: true });
    expect(sf.getValue()).toBe(75);
    expect(sf.getIndex()).toBe(75);

    sf.setIndex(99, { force: true });
    expect(sf.getValue()).toBe(99);
    // At finite end, only in-bounds rows are mounted (no phantom hidden rows)
    expect(sf.element.querySelectorAll(".mtrl-scroll-field__item").length).toBe(3);

    sf.setValues(["Jan", "Feb", "Mar"]);
    expect(sf.getValue()).toBe("Jan");
    expect(sf.getValues().length).toBe(3);
    expect(sf.element.querySelector(".mtrl-scroll-field__item[data-selected]")?.textContent).toBe("Jan");

    sf.destroy();
  });

  test("finite bounds clamp vs loop wrap on keyboard navigation", () => {
    const finite = mount({
      values: [10, 20, 30],
      value: 10,
      loop: false,
    });
    const fContainer = finite.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    key(fContainer, "ArrowUp");
    finite.stop(true);
    expect(finite.getValue()).toBe(10);

    key(fContainer, "End");
    finite.stop(true);
    expect(finite.getValue()).toBe(30);

    key(fContainer, "ArrowDown");
    finite.stop(true);
    expect(finite.getValue()).toBe(30);

    key(fContainer, "Home");
    finite.stop(true);
    expect(finite.getValue()).toBe(10);
    finite.destroy();

    const looped = mount({
      values: [0, 1, 2, 3],
      value: 0,
      loop: true,
    });
    const lContainer = looped.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    key(lContainer, "ArrowUp");
    looped.stop(true);
    expect(looped.getValue()).toBe(3);

    key(lContainer, "ArrowDown");
    looped.stop(true);
    expect(looped.getValue()).toBe(0);
    looped.destroy();
  });

  test("keyboard PageDown, PageUp, Home, End, and typeahead", () => {
    const sf = mount({
      values: Array.from({ length: 30 }, (_, i) => i),
      value: 5,
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;

    key(container, "PageDown");
    sf.stop(true);
    expect(sf.getValue()).toBe(15);

    key(container, "PageUp");
    sf.stop(true);
    expect(sf.getValue()).toBe(5);

    key(container, "End");
    sf.stop(true);
    expect(sf.getValue()).toBe(29);

    key(container, "Home");
    sf.stop(true);
    expect(sf.getValue()).toBe(0);

    // Typeahead
    key(container, "2");
    key(container, "3");
    sf.stop(true);
    expect(sf.getValue()).toBe(23);

    sf.destroy();
  });

  test("isAllowed and syncBounds skip disallowed values", () => {
    let minAllowed = 2;
    const sf = mount({
      values: [0, 1, 2, 3, 4],
      value: 0,
      isAllowed: (v) => Number(v) >= minAllowed,
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    // Initial value 0 is disallowed -> nearest allowed is 2
    expect(sf.getValue()).toBe(2);
    expect(container.getAttribute("aria-valuemin")).toBe("2");
    expect(container.getAttribute("aria-valuemax")).toBe("4");

    minAllowed = 4;
    sf.syncBounds();
    expect(sf.getValue()).toBe(4);
    expect(container.getAttribute("aria-valuemin")).toBe("4");

    sf.destroy();
  });

  test("text-input mode: Enter opens, typing + Enter commits once and returns to scroll, Escape cancels", () => {
    const inputEvents: unknown[] = [];
    const changeEvents: unknown[] = [];
    const domChanges: unknown[] = [];
    const modeEvents: string[] = [];

    const sf = mount({
      values: Array.from({ length: 24 }, (_, i) => i),
      value: 9,
      loop: true,
      format: (v) => String(v).padStart(2, "0"),
      onInput: (e) => inputEvents.push(e.value),
      onChange: (e) => changeEvents.push(e.value),
    });
    sf.on("mode", (e) => modeEvents.push(e.mode));

    sf.element.addEventListener("change", (ev) => {
      domChanges.push((ev as CustomEvent).detail?.value);
    });

    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const input = sf.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;

    // Enter opens input mode with current value "09"
    key(container, "Enter");
    expect(sf.getMode()).toBe("input");
    expect(input.value).toBe("09");
    expect(modeEvents).toEqual(["input"]);

    // Type "15" and commit with Enter
    input.value = "15";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(inputEvents).toContain(15);

    key(input, "Enter");
    expect(sf.getMode()).toBe("scroll");
    expect(sf.getValue()).toBe(15);
    expect(changeEvents).toEqual([15]);
    expect(domChanges).toEqual([15]);
    expect(modeEvents).toEqual(["input", "scroll"]);

    // Enter again, live-type a valid value "20" (updates live), then press Escape -> restores pre-edit 15 without change
    key(container, "Enter");
    expect(sf.getMode()).toBe("input");
    input.value = "20";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key(input, "Escape");
    expect(sf.getMode()).toBe("scroll");
    expect(sf.getValue()).toBe(15);
    expect(changeEvents).toEqual([15]);

    sf.destroy();
  });

  test("skips disallowed intermediate rows on keyboard navigation and never emits disallowed values", () => {
    const emitted: unknown[] = [];
    const sf = mount({
      values: [1, 2, 3, 4],
      value: 1,
      isAllowed: (v) => v === 1 || v === 4,
      onInput: (e) => emitted.push(e.value),
      onChange: (e) => emitted.push(e.value),
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;

    // ArrowDown from 1 skips 2 and 3 (disallowed) and lands on 4
    key(container, "ArrowDown");
    expect(sf.getValue()).toBe(4);
    expect(container.getAttribute("aria-valuenow")).toBe("4");

    // ArrowUp from 4 skips 3 and 2 and lands back on 1
    key(container, "ArrowUp");
    expect(sf.getValue()).toBe(1);

    // PageDown / End / Home skip disallowed rows
    key(container, "PageDown");
    expect(sf.getValue()).toBe(4);
    key(container, "Home");
    expect(sf.getValue()).toBe(1);
    key(container, "End");
    expect(sf.getValue()).toBe(4);

    // No disallowed value was ever emitted
    expect(emitted.every((v) => v === 1 || v === 4)).toBe(true);
    sf.destroy();
  });

  test("rapid keyboard steps, short-list PageDown, and unambiguous digit onTyped", () => {
    const sf = mount({
      values: [0, 15, 30, 45],
      value: 0,
      loop: true,
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;

    // Two rapid ArrowDowns without waiting for animation; never emits old value on frame 0
    const liveValues: unknown[] = [];
    sf.on("input", (e) => liveValues.push(e.value));
    key(container, "ArrowDown");
    key(container, "ArrowDown");
    expect(sf.getValue()).toBe(30);
    expect(container.getAttribute("aria-valuenow")).toBe("30");
    expect(liveValues).toEqual([]);

    // Modifier keys (Ctrl/Meta/Alt) are not intercepted
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(sf.getValue()).toBe(30);

    // PageDown on 4-item list steps by min(10, len - 1) = 3 (less than a full turn)
    sf.setIndex(0, { force: true });
    key(container, "PageDown");
    expect(sf.getValue()).toBe(45);
    sf.destroy();

    // Unambiguous digit typing on 1..12: '9' fires onTyped immediately, '1' waits for second digit
    let typedCalls = 0;
    const hours = mount({
      values: Array.from({ length: 12 }, (_, i) => i + 1),
      value: 1,
      format: (v) => String(v).padStart(2, "0"),
      onTyped: () => { typedCalls++; },
    });
    const hContainer = hours.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    key(hContainer, "9");
    expect(hours.getValue()).toBe(9);
    expect(typedCalls).toBe(1);

    key(hContainer, "1");
    expect(typedCalls).toBe(1); // ambiguous: 10, 11, 12 also start with "1"
    key(hContainer, "2");
    expect(hours.getValue()).toBe(12);
    expect(typedCalls).toBe(2);
    hours.destroy();
  });

  test("events: on/off and CustomEvent detail.value", () => {
    const seen: unknown[] = [];
    const sf = mount({
      values: ["S", "M", "L", "XL"],
      value: "M",
    });

    const handler = (e: { value: unknown }) => seen.push(e.value);
    sf.on("change", handler);

    const domDetails: unknown[] = [];
    sf.element.addEventListener("change", (ev) => {
      domDetails.push((ev as CustomEvent).detail?.value);
    });

    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    key(container, "ArrowDown");
    sf.stop(true);
    expect(seen).toEqual(["L"]);
    expect(domDetails).toEqual(["L"]);

    sf.off("change", handler);
    key(container, "ArrowDown");
    sf.stop(true);
    expect(seen).toEqual(["L"]);
    expect(domDetails).toEqual(["L", "XL"]);

    sf.destroy();
  });

  test("150,000-item list creates and handles typeahead without RangeError", () => {
    const values = Array.from({ length: 150_000 }, (_, i) => i);
    const sf = mount({ values, value: 9 });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;

    expect(container.getAttribute("aria-valuemin")).toBe("0");
    expect(container.getAttribute("aria-valuemax")).toBe("149999");
    expect(sf.element.querySelectorAll(".mtrl-scroll-field__item").length).toBeLessThanOrEqual(7);

    key(container, "4");
    key(container, "2");
    sf.stop(true);
    expect(sf.getValue()).toBe(42);

    sf.destroy();
  });

  test("destroy removes element and stops emitting events", () => {
    const changes: unknown[] = [];
    const sf = mount({
      values: [1, 2, 3],
      value: 1,
      onChange: (e) => changes.push(e.value),
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    expect(sf.element.isConnected).toBe(true);

    sf.destroy();
    expect(sf.element.isConnected).toBe(false);

    key(container, "ArrowDown");
    expect(changes).toEqual([]);
  });

  test("mode='input' at start populates input.value immediately", () => {
    const sf = mount({
      values: Array.from({ length: 24 }, (_, i) => i),
      value: 9,
      mode: "input",
      format: (v) => String(v).padStart(2, "0"),
    });
    const input = sf.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;
    expect(sf.getMode()).toBe("input");
    expect(input.value).toBe("09");
    sf.destroy();
  });

  test("Escape restores by value and never restores a disabled item after setValues", () => {
    const sf = mount({
      values: [1, 2],
      value: 1,
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const input = sf.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;

    // Enter edit mode at value 1 (index 0)
    key(container, "Enter");
    expect(sf.getMode()).toBe("input");
    expect(sf.getValue()).toBe(1);

    // Replace values so index 0 is disabled (3) and index 1 is allowed (4)
    sf.setValues([{ value: 3, disabled: true }, 4]);
    expect(sf.getValue()).toBe(4);

    // Escape must not restore disabled 3 via stale index 0; falls back to current allowed 4
    key(input, "Escape");
    expect(sf.getMode()).toBe("scroll");
    expect(sf.getValue()).toBe(4);
    sf.destroy();
  });

  test("wheel moves nothing and emits nothing when every value is disabled", async () => {
    const changes: unknown[] = [];
    const inputs: unknown[] = [];
    const sf = mount({
      values: [
        { value: 1, disabled: true },
        { value: 2, disabled: true },
      ],
      onInput: (e) => inputs.push(e.value),
      onChange: (e) => changes.push(e.value),
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const initial = sf.getValue();

    const WheelEventCtor = (globalThis as unknown as { WheelEvent?: typeof WheelEvent }).WheelEvent ?? dom.window.WheelEvent;
    container.dispatchEvent(new WheelEventCtor("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 200));

    expect(sf.getValue()).toBe(initial);
    expect(inputs).toEqual([]);
    expect(changes).toEqual([]);
    sf.destroy();
  });

  test("a11y: visible label wires aria-labelledby, string lists use 1-based valuenow + valuetext, numeric strings infer inputmode=numeric, deferred setValues populates input mode", () => {
    // Visible label wires aria-labelledby on spinbutton and input (when ariaLabel is not explicitly set)
    const months = mount({
      label: "Month",
      values: ["Jan", "Feb", "Mar"],
      value: "Feb",
    });
    const mLabel = months.element.querySelector(".mtrl-scroll-field__field-label") as HTMLLabelElement;
    const mContainer = months.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const mInput = months.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;
    expect(mLabel.id).toBeTruthy();
    expect(mContainer.getAttribute("aria-labelledby")).toBe(mLabel.id);
    expect(mContainer.getAttribute("aria-label")).toBeNull();
    expect(mInput.getAttribute("aria-labelledby")).toBe(mLabel.id);
    expect(mLabel.htmlFor).toBe(mInput.id);
    // String list: 1-based aria-valuenow/min/max + visible string in aria-valuetext
    expect(mContainer.getAttribute("aria-valuemin")).toBe("1");
    expect(mContainer.getAttribute("aria-valuemax")).toBe("3");
    expect(mContainer.getAttribute("aria-valuenow")).toBe("2");
    expect(mContainer.getAttribute("aria-valuetext")).toBe("Feb");
    expect(mInput.inputMode).toBe("text");
    months.destroy();

    // Numeric string list infers inputmode="numeric"; deferred setValues populates input.value in input mode
    const mins = mount({
      label: "Minutes",
      values: [],
      mode: "input",
    });
    const minInput = mins.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;
    expect(minInput.value).toBe("");
    mins.setValues(["00", "15", "30", "45"]);
    expect(minInput.value).toBe("00");
    expect(minInput.inputMode).toBe("numeric");
    mins.destroy();
  });

  test("setValues cancels an in-flight animated gesture before rebasing", () => {
    const sf = mount({
      values: [1, 2, 3, 4, 5],
      value: 1,
    });
    sf.setIndex(4, { animate: true });
    sf.setValues(["A", "B", "C"]);
    sf.stop(true);
    expect(sf.getValue()).toBe("A");
    sf.destroy();
  });

  test("blurring text-input mode commits valid value or restores invalid and returns to scroll mode", () => {
    const sf = mount({
      values: [60, 72, 75],
      value: 72,
    });
    const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const input = sf.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;

    key(container, "Enter");
    expect(sf.getMode()).toBe("input");
    input.value = "75";
    input.dispatchEvent(new FocusEvent("blur"));
    expect(sf.getMode()).toBe("scroll");
    expect(sf.getValue()).toBe(75);

    key(container, "Enter");
    input.value = "999";
    input.dispatchEvent(new FocusEvent("blur"));
    expect(sf.getMode()).toBe("scroll");
    expect(sf.getValue()).toBe(75);
    expect(input.value).toBe("75");
    sf.destroy();
  });
});
