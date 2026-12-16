import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createMenu from "../../../src/components/menu";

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

describe("menu horizontal variant", () => {
  test("applies mtrl-menu--horizontal and marks icon-only items", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      variant: "horizontal",
      items: [
        { id: "cut", text: "Cut", icon: "<svg></svg>" },
        { id: "solo", text: "", icon: "<svg></svg>" },
      ],
    });
    expect(menu.element.classList.contains("mtrl-menu--horizontal")).toBe(true);
    expect(menu.element.classList.contains("mtrl-menu--vertical")).toBe(false);
    const items = menu.element.querySelectorAll(".mtrl-menu__item");
    expect(items[0]?.classList.contains("mtrl-menu__item--icon-only")).toBe(false);
    expect(items[1]?.classList.contains("mtrl-menu__item--icon-only")).toBe(true);
    expect(items[1]?.querySelector(".mtrl-menu__item-text")).toBeNull();
    menu.destroy();
  });
});
