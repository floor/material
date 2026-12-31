import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineTabs } from "../../src/elements/tabs";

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
  customElements: dom.window.customElements,
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  defineTabs();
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

test("changing the value attribute keeps the tab bar and tabs in place", () => {
  const host = document.createElement("m-tabs") as any;
  host.setAttribute("value", "a");
  host.innerHTML = '<m-tab value="a">One</m-tab><m-tab value="b">Two</m-tab>';
  document.body.appendChild(host);

  const listBefore = host.shadowRoot!.querySelector('[role="tablist"]');
  const tabBefore = host.shadowRoot!.querySelector('[role="tab"]');
  expect(listBefore).not.toBeNull();

  const changes: unknown[] = [];
  host.addEventListener("change", (event: Event) => {
    changes.push((event as CustomEvent).detail);
  });

  host.setAttribute("value", "b");

  const listAfter = host.shadowRoot!.querySelector('[role="tablist"]');
  const tabAfter = host.shadowRoot!.querySelector('[role="tab"]');
  expect(listAfter).toBe(listBefore);
  expect(tabAfter).toBe(tabBefore);
  expect(host.value).toBe("b");
  expect(changes).toEqual([]);

  host.removeAttribute("value");
  const listAfterRemove = host.shadowRoot!.querySelector('[role="tablist"]');
  expect(listAfterRemove).toBe(listBefore);
});