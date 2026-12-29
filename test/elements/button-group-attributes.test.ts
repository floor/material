import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { buttonGroupElement, buttonGroupItemDeclaration } from "../../src/elements/button-group";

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
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  if (!dom.window.customElements.get("m-button-group-item")) {
    dom.window.customElements.define(
      "m-button-group-item",
      createDeclarationClass(buttonGroupItemDeclaration.attributes),
    );
  }
  if (!dom.window.customElements.get("m-button-group")) {
    dom.window.customElements.define("m-button-group", createElementClass(buttonGroupElement.spec));
  }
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

test("normalizes empty and invalid variant and density attributes on <m-button-group>", () => {
  const host = document.createElement("m-button-group");
  host.innerHTML = '<m-button-group-item value="a">A</m-button-group-item>';
  document.body.appendChild(host);

  const root = host.shadowRoot?.querySelector(".mtrl-button-group") ?? host.querySelector(".mtrl-button-group");
  expect(root).not.toBeNull();

  for (const bad of ["", "bogus"]) {
    host.setAttribute("variant", bad);
    expect(root!.getAttribute("data-variant")).toBe("outlined");
    expect(root!.classList.contains("mtrl-button-group--outlined")).toBe(true);
    expect(root!.classList.contains(`mtrl-button-group--${bad}`)).toBe(false);
  }

  for (const bad of ["", "tiny"]) {
    host.setAttribute("density", bad);
    expect(root!.getAttribute("data-density")).toBe("default");
    expect(root!.classList.contains(`mtrl-button-group--density-${bad}`)).toBe(false);
  }
});
