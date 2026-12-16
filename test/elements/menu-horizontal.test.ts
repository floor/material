import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { menuElement, menuItemDeclaration } from "../../src/elements/menu";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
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
  dom.window.customElements.define("test-menu-horizontal-item", createDeclarationClass(menuItemDeclaration.attributes));
  dom.window.customElements.define("test-menu-horizontal", createElementClass(menuElement.spec));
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

test("m-menu variant=horizontal renders .mtrl-menu--horizontal", async () => {
  const host = document.createElement("test-menu-horizontal");
  host.setAttribute("variant", "horizontal");
  const item = document.createElement("test-menu-horizontal-item");
  item.setAttribute("value", "a");
  item.textContent = "Cut";
  host.append(item);
  document.body.append(host);
  await Promise.resolve();

  const surface = host.shadowRoot?.querySelector(".mtrl-menu");
  expect(surface?.classList.contains("mtrl-menu--horizontal")).toBe(true);
  expect(surface?.classList.contains("mtrl-menu--vertical")).toBe(false);
  expect(surface?.getAttribute("aria-orientation")).toBe("horizontal");
});
