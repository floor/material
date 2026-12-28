import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { extendedFabElement } from "../../src/elements/extended-fab";
import { fabElement } from "../../src/elements/fab";
import { createElementClass } from "../../src/elements/define";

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
  dom.window.customElements.define("test-fab", createElementClass(fabElement.spec));
  dom.window.customElements.define("test-extended-fab", createElementClass(extendedFabElement.spec));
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

for (const tag of ["test-fab", "test-extended-fab"]) {
  test(`${tag} updates position without replacing the button`, async () => {
    const host = document.createElement(tag);
    host.setAttribute("position", "bottom-right");
    host.setAttribute("aria-label", "Save");
    document.body.append(host);
    await Promise.resolve();
    const button = host.shadowRoot!.querySelector("button")!;
    const has = (suffix: string) => Array.from(button.classList).some(c => c.endsWith("--" + suffix));
    button.focus();
    expect(has("bottom-right")).toBe(true);

    host.setAttribute("position", "top-left");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(host.shadowRoot!.activeElement).toBe(button);
    expect(has("top-left")).toBe(true);
    expect(has("bottom-right")).toBe(false);

    host.removeAttribute("position");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(host.shadowRoot!.activeElement).toBe(button);
    expect(has("top-left")).toBe(false);
    expect(has("")).toBe(false);
  });

  test(`${tag} respects explicit placement when position changes`, async () => {
    const host = document.createElement(tag);
    host.setAttribute("aria-label", "Save");
    host.setAttribute("placement", "none");
    host.setAttribute("position", "bottom-right");
    document.body.append(host);
    await Promise.resolve();
    const button = host.shadowRoot!.querySelector("button")!;
    const classes = button.className;

    host.setAttribute("position", "top-left");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(button.className).toBe(classes);

    host.removeAttribute("placement");
    await Promise.resolve();
    const restored = host.shadowRoot!.querySelector("button")!;
    expect(Array.from(restored.classList).some(c => c.endsWith("--top-left"))).toBe(true);
  });
}
