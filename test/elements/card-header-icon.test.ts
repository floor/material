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
  dom.window.customElements.define("test-card-icon", createElementClass(cardElement.spec));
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

test("m-card maps the header-icon slot into the card-owned header icon", async () => {
  const host = document.createElement("test-card-icon");
  const icon = document.createElement("span");
  icon.slot = "header-icon";
  icon.textContent = "i";
  const headline = document.createElement("span");
  headline.slot = "headline";
  headline.textContent = "Title";
  host.append(icon, headline);
  document.body.append(host);
  await Promise.resolve();

  const wrapper = host.shadowRoot?.querySelector(".mtrl-card__header-icon");
  expect(wrapper).not.toBeNull();
  expect(wrapper?.querySelector('slot[name="header-icon"]')).not.toBeNull();
  expect(cardElement.spec.slots).toContain("header-icon");

  icon.remove();
  await Promise.resolve();
  await Promise.resolve();
  expect(host.shadowRoot?.querySelector(".mtrl-card__header-icon")).toBeNull();
});

test("m-card without a header-icon slot paints no header icon", async () => {
  const host = document.createElement("test-card-icon");
  host.setAttribute("headline", "Title");
  document.body.append(host);
  await Promise.resolve();
  expect(host.shadowRoot?.querySelector(".mtrl-card__header-icon")).toBeNull();
});
