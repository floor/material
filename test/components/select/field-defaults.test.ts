// test/components/select/field-defaults.test.ts
//
// The select owns its field's shape: app-wide text-field defaults for
// multiline/rows or suggestions must not turn the select into a textarea or a
// suggestion combobox.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../../dom-globals";
import { clearGlobalDefaults, setComponentDefaults } from "../../../src/core/config/global";
import createSelect from "../../../src/components/select";
import { defineSelect, type SelectElement } from "../../../src/elements/select";
import { registerStyles } from "../../../src/elements/styles";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
let restore: (() => void) | undefined;

beforeAll(() => {
  const w = dom.window;
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    HTMLInputElement: w.HTMLInputElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ "text-field": "", menu: "", select: "", ripple: "" });
  defineSelect();
});

afterAll(() => {
  restore?.();
  dom.window.close();
});

afterEach(() => {
  clearGlobalDefaults();
  dom.window.document.body.replaceChildren();
});

const options = [{ id: "apple", text: "Apple" }];
const setTextFieldDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;

const expectOneLine = (element: HTMLElement, input: Element) => {
  expect(input.localName).toBe("input");
  expect(input.getAttribute("type")).toBe("text");
  expect(element.classList.contains("mtrl-text-field--multiline")).toBe(false);
  expect(element.classList.contains("mtrl-text-field--rows")).toBe(false);
  expect(element.classList.contains("mtrl-text-field--max-rows")).toBe(false);
  expect(element.style.getPropertyValue("--mtrl-text-field-rows")).toBe("");
  expect(element.style.getPropertyValue("--mtrl-text-field-max-rows")).toBe("");
};

describe("select field ignores text-field defaults", () => {
  test("factory keeps one line when text-field defaults set multiline and rows", () => {
    setComponentDefaults("text-field", { type: "multiline", rows: 3 });
    const select = createSelect({ label: "Fruit", options });
    expectOneLine(select.element, select.textField.input);
    expect(select.textField.input.getAttribute("aria-autocomplete")).toBeNull();
    select.destroy();
  });

  test("factory keeps one line when text-field defaults use the legacy multiline spelling", () => {
    setTextFieldDefaults("text-field", { multiline: true });
    const select = createSelect({ label: "Fruit", options });
    expectOneLine(select.element, select.textField.input);
    expect(select.textField.input.getAttribute("aria-autocomplete")).toBeNull();
    select.destroy();
  });

  test("factory has no suggestions when text-field defaults set suggestions", () => {
    setComponentDefaults("text-field", {
      suggestions: [{ text: "Apple" }],
    });
    const select = createSelect({ label: "Fruit", options });
    expectOneLine(select.element, select.textField.input);
    expect(select.textField.input.getAttribute("aria-autocomplete")).toBeNull();
    select.destroy();
  });

  test("factory keeps one line without suggestions when both defaults are set", () => {
    setComponentDefaults("text-field", {
      type: "multiline",
      rows: 3,
      suggestions: [{ text: "Apple" }],
    });
    const select = createSelect({ label: "Fruit", options });
    expectOneLine(select.element, select.textField.input);
    expect(select.textField.input.getAttribute("aria-autocomplete")).toBeNull();
    select.destroy();
  });

  test("m-select keeps one line when text-field defaults set multiline and rows", () => {
    setComponentDefaults("text-field", { type: "multiline", rows: 3 });
    const host = dom.window.document.createElement("m-select") as SelectElement;
    host.setAttribute("label", "Fruit");
    const option = dom.window.document.createElement("m-select-option");
    option.setAttribute("value", "apple");
    option.textContent = "Apple";
    host.append(option);
    dom.window.document.body.append(host);
    const root = host.shadowRoot!;
    const input = root.querySelector(".mtrl-text-field__input")!;
    const field = input.closest(".mtrl-text-field") as HTMLElement;
    expectOneLine(field, input);
    expect(input.getAttribute("aria-autocomplete")).toBeNull();
    host.remove();
  });

  test("m-select keeps one line when text-field defaults use the legacy multiline spelling", () => {
    setTextFieldDefaults("text-field", { multiline: true });
    const host = dom.window.document.createElement("m-select") as SelectElement;
    host.setAttribute("label", "Fruit");
    const option = dom.window.document.createElement("m-select-option");
    option.setAttribute("value", "apple");
    option.textContent = "Apple";
    host.append(option);
    dom.window.document.body.append(host);
    const root = host.shadowRoot!;
    const input = root.querySelector(".mtrl-text-field__input")!;
    const field = input.closest(".mtrl-text-field") as HTMLElement;
    expectOneLine(field, input);
    expect(input.getAttribute("aria-autocomplete")).toBeNull();
    host.remove();
  });

  test("m-select has no suggestions when text-field defaults set suggestions", () => {
    setComponentDefaults("text-field", {
      suggestions: [{ text: "Apple" }],
    });
    const host = dom.window.document.createElement("m-select") as SelectElement;
    host.setAttribute("label", "Fruit");
    const option = dom.window.document.createElement("m-select-option");
    option.setAttribute("value", "apple");
    option.textContent = "Apple";
    host.append(option);
    dom.window.document.body.append(host);
    const root = host.shadowRoot!;
    const input = root.querySelector(".mtrl-text-field__input")!;
    const field = input.closest(".mtrl-text-field") as HTMLElement;
    expectOneLine(field, input);
    expect(input.getAttribute("aria-autocomplete")).toBeNull();
    host.remove();
  });
});
