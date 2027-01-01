import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { buttonElement } from "../../src/elements/button";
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
  dom.window.customElements.define("test-button", createElementClass(buttonElement.spec));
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

test("nested label text controls whether the icon is decorative", async () => {
  const host = document.createElement("test-button");
  host.setAttribute("icon", "<svg></svg>");
  host.innerHTML = "<span><b>Save</b></span>";
  document.body.append(host);
  const label = host.querySelector("b")!;
  const icon = host.shadowRoot!.querySelector(".mtrl-button__icon")!;
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  label.firstChild!.textContent = "";
  await Promise.resolve();
  expect(icon.hasAttribute("aria-hidden")).toBe(false);
  label.textContent = "Save";
  await Promise.resolve();
  expect(icon.getAttribute("aria-hidden")).toBe("true");
});

test("button retains focus when its icon changes, clears and returns", async () => {
  const host = document.createElement("test-button");
  host.textContent = "Save";
  host.setAttribute("icon", "<svg data-i='1'></svg>");
  document.body.append(host);
  await Promise.resolve();
  const root = host.shadowRoot!;
  const button = root.querySelector("button")!;
  button.focus();
  expect(button.querySelector("[data-i]")?.getAttribute("data-i")).toBe("1");

  for (const id of ["2", null, "3"]) {
    if (id) host.setAttribute("icon", `<svg data-i='${id}'></svg>`);
    else host.removeAttribute("icon");
    await Promise.resolve();
    expect(root.querySelector("button")).toBe(button);
    expect(root.activeElement).toBe(button);
    expect(button.querySelector("[data-i]")?.getAttribute("data-i") ?? null).toBe(id);
    expect(Array.from(button.classList).some(c => c.endsWith("--icon"))).toBe(Boolean(id));
  }
});
