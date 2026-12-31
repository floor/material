// test/elements/fieldset-built-disabled.test.ts
// A form element built inside a disabled <fieldset> before it is connected:
// its inner control must be disabled, as a native control in the group is.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineScrollField, type ScrollFieldElement } from "../../src/elements/scroll-field";
import { defineTextField, type TextFieldElement } from "../../src/elements/text-field";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

beforeAll(() => {
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    SVGElement: w.SVGElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    FocusEvent: w.FocusEvent,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  registerStyles({ "text-field": "", "scroll-field": "", ripple: "" });
  defineTextField();
  defineScrollField();
});

afterEach(() => {
  document.body.replaceChildren();
});

afterAll(() => {
  restore();
  w.close();
});

test("<m-text-field> built inside a disabled fieldset before insertion has a disabled input", () => {
  const form = document.createElement("form");
  const group = form.appendChild(document.createElement("fieldset"));
  group.disabled = true;

  const field = document.createElement("m-text-field") as TextFieldElement;
  field.setAttribute("label", "Name");
  group.append(field);
  document.body.append(form);

  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.disabled).toBe(true);
});

test("<m-text-field> rebuilt inside a disabled fieldset by an attribute change has a disabled input", () => {
  const group = document.body.appendChild(document.createElement("fieldset"));
  group.disabled = true;
  const field = group.appendChild(document.createElement("m-text-field")) as TextFieldElement;
  field.setAttribute("label", "Name");

  field.setAttribute("label", "Email");

  expect(field.shadowRoot!.querySelector("input")!.disabled).toBe(true);
});

test("<m-text-field> whose own disabled is removed inside a disabled fieldset keeps a disabled input", () => {
  const group = document.body.appendChild(document.createElement("fieldset"));
  group.disabled = true;
  const field = group.appendChild(document.createElement("m-text-field")) as TextFieldElement;
  field.setAttribute("disabled", "");

  field.removeAttribute("disabled");

  expect(field.shadowRoot!.querySelector("input")!.disabled).toBe(true);
});

test("<m-scroll-field> whose disabled is set to false inside a disabled fieldset stays disabled", () => {
  const group = document.body.appendChild(document.createElement("fieldset"));
  group.disabled = true;
  const field = group.appendChild(document.createElement("m-scroll-field")) as ScrollFieldElement;
  field.disabled = true;

  field.disabled = false;

  expect(field.isDisabled()).toBe(true);
});

test("<m-text-field> in the first legend of an inner disabled fieldset inside a disabled fieldset has a disabled input", () => {
  const outer = document.body.appendChild(document.createElement("fieldset"));
  outer.disabled = true;
  const inner = outer.appendChild(document.createElement("fieldset"));
  inner.disabled = true;
  const legend = inner.appendChild(document.createElement("legend"));
  const field = legend.appendChild(document.createElement("m-text-field")) as TextFieldElement;

  expect(field.shadowRoot!.querySelector("input")!.disabled).toBe(true);
});
