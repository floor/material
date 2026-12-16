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
});
