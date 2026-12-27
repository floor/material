// test/elements/text-field-type.test.ts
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
import { registerStyles } from "../../src/elements/styles";

let restoreDOM: (() => void) | undefined;
let formValues: unknown[][];
let restoreMatches: (() => void) | undefined;

afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  formValues = [];
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", {
    configurable: true,
    value: () => ({
      setFormValue: (...args: unknown[]) => { formValues.push(args); },
      setValidity: () => {},
      validity: { valid: true, customError: false },
      form: null,
    }),
  });
  // jsdom reports :autofill/: -webkit-autofill as matching every input; a real
  // browser input is not autofilled, so the empty-state update must see false.
  const matches = dom.window.Element.prototype.matches;
  dom.window.Element.prototype.matches = function (selector: string) {
    if (selector === ":-webkit-autofill" || selector === ":autofill" || selector === ":autofill, :-webkit-autofill") return false;
    return matches.call(this, selector);
  };
  restoreMatches = () => { dom.window.Element.prototype.matches = matches; };
  registerStyles({ ripple: "", "text-field": "" });
  defineTextField();
});
afterEach(async () => {
  try {
    document.body.replaceChildren();
    await Promise.resolve();
  } finally {
    restoreMatches?.();
    restoreDOM?.();
  }
});

describe("<m-text-field>: text to number and date", () => {
  for (const kind of ["number", "date"] as const) {
    test(`switching text "abc" to ${kind} empties the value, field state and form value`, () => {
      const host = document.createElement("m-text-field") as Element & { value: string };
      host.setAttribute("label", "Value");
      host.setAttribute("value", "abc");
      document.body.append(host);
      const root = host.shadowRoot!;
      const input = root.querySelector("input") as HTMLInputElement;
      const field = root.querySelector(".mtrl-text-field") as HTMLElement;
      expect(input.value).toBe("abc");
      expect(field.classList.contains("mtrl-text-field--empty")).toBe(false);
      expect(formValues.at(-1)?.[0]).toBe("abc");

      host.setAttribute("type", kind);
      expect(root.querySelector("input")).toBe(input);
      expect(input.value).toBe("");
      expect(host.value).toBe("");
      expect(field.classList.contains("mtrl-text-field--empty")).toBe(true);
      expect(formValues.at(-1)?.[0]).toBe("");
    });
  }
});
