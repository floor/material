import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { cardElement } from "../../src/elements/card";
import { createElementClass } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-card-hl", createElementClass(cardElement.spec));
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

test("m-card defaults its header title to h3 and honours heading-level 1-6", () => {
  const host = document.createElement("test-card-hl");
  host.setAttribute("headline", "Overview");
  document.body.append(host);

  expect(host.shadowRoot?.querySelector(".mtrl-card__header-title")?.localName).toBe("h3");

  for (const level of [1, 2, 4, 5, 6] as const) {
    host.setAttribute("heading-level", String(level));
    const title = host.shadowRoot?.querySelector(".mtrl-card__header-title");
    expect(title?.localName).toBe(`h${level}`);
  }
});

test("m-card heading-level falls back to h3 when out of range or removed", () => {
  const host = document.createElement("test-card-hl");
  host.setAttribute("headline", "Overview");
  host.setAttribute("heading-level", "2");
  document.body.append(host);

  expect(host.shadowRoot?.querySelector(".mtrl-card__header-title")?.localName).toBe("h2");

  for (const bad of ["0", "7", "-2", "2.5", "abc"]) {
    host.setAttribute("heading-level", bad);
    expect(host.shadowRoot?.querySelector(".mtrl-card__header-title")?.localName).toBe("h3");
  }

  host.setAttribute("heading-level", "4");
  expect(host.shadowRoot?.querySelector(".mtrl-card__header-title")?.localName).toBe("h4");

  host.removeAttribute("heading-level");
  expect(host.shadowRoot?.querySelector(".mtrl-card__header-title")?.localName).toBe("h3");
});
