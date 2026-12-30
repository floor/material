// test/elements/card-padding.test.ts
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
  dom.window.customElements.define("m-card", createElementClass(cardElement.spec));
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

test("m-card padding=false matches factory content", () => {
  document.body.innerHTML = '<m-card padding="false">Body</m-card>';
  const content = document.querySelector("m-card")?.shadowRoot?.querySelector(".mtrl-card__content");
  expect(content?.querySelector("slot")?.assignedNodes()[0]?.textContent).toBe("Body");
  expect(content?.className).toContain("mtrl-card__content--no-padding");
});

test("m-card pads default content and restores padding when the attribute changes or is removed", () => {
  document.body.innerHTML = "<m-card>Body</m-card>";
  const host = document.querySelector("m-card")!;
  const hasNoPadding = () => host.shadowRoot!
    .querySelector(".mtrl-card__content")!.classList.contains("mtrl-card__content--no-padding");

  expect(hasNoPadding()).toBe(false);
  host.setAttribute("padding", "false");
  expect(hasNoPadding()).toBe(true);
  host.setAttribute("padding", "true");
  expect(hasNoPadding()).toBe(false);
  host.setAttribute("padding", "false");
  host.removeAttribute("padding");
  expect(hasNoPadding()).toBe(false);
});
