import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createCarousel from "../../../src/components/carousel";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", { configurable: true, value: 360 });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", { configurable: true, value: 200 });
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

describe("carousel disabled item", () => {
  test("marks disabled slides with aria-disabled=true and .mtrl-carousel__item--disabled", () => {
    const carousel = createCarousel({
      slides: [
        { title: "First", disabled: true },
        { title: "Second" },
      ],
    });
    document.body.append(carousel.element);
    const items = carousel.element.querySelectorAll(".mtrl-carousel__item");
    expect(items[0]?.getAttribute("aria-disabled")).toBe("true");
    expect(items[0]?.classList.contains("mtrl-carousel__item--disabled")).toBe(true);
    expect(items[1]?.hasAttribute("aria-disabled")).toBe(false);
    expect(items[1]?.classList.contains("mtrl-carousel__item--disabled")).toBe(false);
    carousel.destroy();
  });

  test("skips disabled slides on ArrowRight/ArrowLeft and keeps disabled descendants out of tab order", () => {
    const btn = document.createElement("button");
    btn.textContent = "Action";
    const carousel = createCarousel({
      slides: [
        { title: "A" },
        { title: "B", disabled: true, content: btn },
        { title: "C" },
      ],
    });
    document.body.append(carousel.element);
    const items = Array.from(carousel.element.querySelectorAll(".mtrl-carousel__item")) as HTMLElement[];
    expect(btn.getAttribute("tabindex")).toBe("-1");
    items[0]!.focus();
    items[0]!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(items[2]!);
    items[2]!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(items[0]!);
    carousel.destroy();
  });

  test("skips disabled leading and trailing slides on Home and End", () => {
    const carousel = createCarousel({
      slides: [
        { title: "D0", disabled: true },
        { title: "A" },
        { title: "B" },
        { title: "D1", disabled: true },
      ],
    });
    document.body.append(carousel.element);
    const items = Array.from(carousel.element.querySelectorAll(".mtrl-carousel__item")) as HTMLElement[];
    items[1]!.focus();
    items[1]!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(items[2]!);
    items[2]!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(document.activeElement).toBe(items[1]!);
    carousel.destroy();
  });
});
