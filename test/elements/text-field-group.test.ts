import { installGlobals } from "../dom-globals";
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const globals = {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent, CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver, customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};

import { defineTextFieldGroup, textFieldGroupElement } from "../../src/elements/text-field-group";
import { registerStyles } from "../../src/elements/styles";

let restoreDOM: (() => void) | undefined;

afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", {
    configurable: true,
    value: () => ({ setFormValue() {}, setValidity() {}, validity: { valid: true, customError: false } }),
  });
  registerStyles({ ripple: "", "text-field": "" });
  defineTextFieldGroup();
});
afterEach(() => {
  dom.window.document.body.innerHTML = "";
  restoreDOM?.();
  restoreDOM = undefined;
});

describe("<m-text-field-group>", () => {
  test("defines the custom element and updates orientation and ARIA attributes live", () => {
    const attrs = textFieldGroupElement.spec.attributes;
    expect("orientation" in attrs).toBe(true);
    expect("aria-label" in attrs).toBe(true);
    expect("aria-labelledby" in attrs).toBe(true);

    const group = document.createElement("m-text-field-group");
    group.setAttribute("orientation", "vertical");
    group.setAttribute("aria-label", "Address");
    document.body.appendChild(group);

    const root = group.shadowRoot?.querySelector("[role='group']") as HTMLElement | null;
    expect(root).not.toBeNull();
    expect(root?.classList.contains("mtrl-text-field-group--vertical")).toBe(true);
    expect(root?.getAttribute("aria-label")).toBe("Address");

    group.setAttribute("orientation", "horizontal");
    expect(root?.classList.contains("mtrl-text-field-group--horizontal")).toBe(true);
    expect(root?.classList.contains("mtrl-text-field-group--vertical")).toBe(false);

    const heading = document.createElement("h2");
    heading.id = "heading-1";
    heading.textContent = "Shipping name";
    document.body.appendChild(heading);

    group.setAttribute("aria-labelledby", "heading-1");
    expect(root?.getAttribute("aria-labelledby")).toBeNull();
    expect(root?.getAttribute("aria-label")).toBe("Shipping name");

    group.removeAttribute("aria-labelledby");
    expect(root?.getAttribute("aria-label")).toBe("Address");
  });

  test("continues tracking error state after a child shadow root rebuilds its inner field", async () => {
    const group = document.createElement("m-text-field-group");
    const makeChild = () => {
      const el = document.createElement("div");
      const sr = el.attachShadow({ mode: "open" });
      const inner = document.createElement("div");
      inner.className = "mtrl-text-field";
      sr.appendChild(inner);
      return el;
    };
    const c0 = makeChild();
    const c1 = makeChild();
    const c2 = makeChild();
    group.append(c0, c1, c2);
    document.body.appendChild(group);

    // Wait for microtask/slot sync
    await Promise.resolve();
    expect(c1.style.getPropertyValue("--mtrl-text-field-corner-ss")).toContain("extra-small");

    // Simulate child field rebuild (like form.reset() or label/type change)
    const rebuilt = document.createElement("div");
    rebuilt.className = "mtrl-text-field";
    c1.shadowRoot!.replaceChildren(rebuilt);
    await Promise.resolve();

    // Toggling error on the rebuilt inner field must still disconnect c1
    rebuilt.classList.add("mtrl-text-field--error");
    await Promise.resolve();
    expect(c1.style.getPropertyValue("--mtrl-text-field-corner-ss")).toBe("");
    expect(c0.style.getPropertyValue("--mtrl-text-field-corner-se")).toBe("");

    // Rebuilding clean must reconnect c1
    const clean = document.createElement("div");
    clean.className = "mtrl-text-field";
    c1.shadowRoot!.replaceChildren(clean);
    await Promise.resolve();
    expect(c1.style.getPropertyValue("--mtrl-text-field-corner-ss")).toContain("extra-small");
  });
});
