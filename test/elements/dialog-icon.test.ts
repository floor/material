import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { dialogElement } from "../../src/elements/dialog";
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
  dom.window.customElements.define("test-dialog-icon", createElementClass(dialogElement.spec));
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

test("m-dialog maps the icon slot and shows the with-icon modifier only when it has content", async () => {
  const host = document.createElement("test-dialog-icon");
  host.setAttribute("headline", "Delete file?");
  const icon = document.createElement("span");
  icon.slot = "icon";
  icon.textContent = "!";
  host.append(icon);
  document.body.append(host);
  await Promise.resolve();

  const root = host.shadowRoot!;
  const dialog = root.querySelector(".mtrl-dialog")!;
  const wrapper = root.querySelector(".mtrl-dialog__icon") as HTMLElement | null;
  expect(wrapper).not.toBeNull();
  expect(wrapper?.querySelector('slot[name="icon"]')).not.toBeNull();
  expect(wrapper?.style.display).not.toBe("none");
  expect(dialog.classList.contains("mtrl-dialog--with-icon")).toBe(true);
  expect(dialogElement.spec.slots).toContain("icon");

  icon.remove();
  wrapper?.querySelector("slot")?.dispatchEvent(new (dom.window.Event as typeof Event)("slotchange"));
  await Promise.resolve();
  expect(wrapper?.style.display).toBe("none");
  expect(dialog.classList.contains("mtrl-dialog--with-icon")).toBe(false);
});

test("m-dialog without icon content hides the icon wrapper and keeps the basic layout", async () => {
  const host = document.createElement("test-dialog-icon");
  host.setAttribute("headline", "Title");
  host.textContent = "Body";
  document.body.append(host);
  await Promise.resolve();
  const root = host.shadowRoot!;
  const dialog = root.querySelector(".mtrl-dialog")!;
  const wrapper = root.querySelector(".mtrl-dialog__icon") as HTMLElement | null;
  expect(wrapper?.style.display).toBe("none");
  expect(dialog.classList.contains("mtrl-dialog--with-icon")).toBe(false);
});

test("m-dialog fullscreen or size fullscreen does not add the hero icon wrapper", async () => {
  const host = document.createElement("test-dialog-icon");
  host.setAttribute("headline", "Title");
  host.setAttribute("fullscreen", "");
  document.body.append(host);
  await Promise.resolve();
  expect(host.shadowRoot?.querySelector(".mtrl-dialog__icon")).toBeNull();
});
