import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { switchElement, type SwitchElement } from "../../src/elements/switch";
import { createElementClass } from "../../src/elements/define";

const ICON = '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>';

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
  dom.window.customElements.define("test-switch-unselected-icon", createElementClass(switchElement.spec));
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

test("<m-switch> maps unselected-icon to the factory unselectedIcon option", () => {
  expect(switchElement.spec.attributes?.["unselected-icon"]).toMatchObject({
    type: "string",
    config: "unselectedIcon",
  });
});

test("<m-switch unselected-icon> draws the unselected handle icon", async () => {
  const host = document.createElement("test-switch-unselected-icon") as SwitchElement;
  host.setAttribute("aria-label", "Off");
  host.setAttribute("unselected-icon", ICON);
  document.body.append(host);
  await Promise.resolve();

  const root = host.shadowRoot!;
  const control = root.querySelector(".mtrl-switch")!;
  const unselected = root.querySelector(".mtrl-switch__thumb-icon--unselected");
  expect(control.classList.contains("mtrl-switch--icons")).toBe(true);
  expect(unselected).not.toBeNull();
  expect(unselected?.querySelector("svg")).not.toBeNull();
  expect(root.querySelectorAll(".mtrl-switch__thumb-icon").length).toBe(2);
});
