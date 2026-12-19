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

import { defineTextField } from "../../src/elements/text-field";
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
  defineTextField();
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

    group.setAttribute("aria-labelledby", "heading-1");
    expect(root?.getAttribute("aria-labelledby")).toBe("heading-1");
  });
});
