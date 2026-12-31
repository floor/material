// test/elements/select-variants.test.ts
//
// One window for the whole file: the element class is built once per process
// on the first window's HTMLElement, so a second JSDOM realm in the same
// process rejects the constructor on createElement("m-select").
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { defineSelect, type SelectElement } from "../../src/elements/select";
import type { SelectComponent } from "../../src/components/select/types";
import { assertReachable } from "../components/select/field-methods-assert";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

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

test("the select element maps filled, outlined and baseline to the text field's variants", async () => {
  const w = dom.window;
  const host = w.document.createElement("m-select") as SelectElement;
  host.setAttribute("label", "Fruit");
  host.setAttribute("variant", "baseline");
  const option = w.document.createElement("m-select-option");
  option.setAttribute("value", "apple");
  option.textContent = "Apple";
  host.append(option);
  w.document.body.append(host);
  const root = host.shadowRoot!;
  expect(root.querySelector(".mtrl-text-field--baseline")).not.toBeNull();
  expect(root.querySelector(".mtrl-text-field--filled")).toBeNull();
  host.setAttribute("variant", "outlined");
  expect(root.querySelector(".mtrl-text-field--outlined")).not.toBeNull();
  host.setAttribute("variant", "filled");
  expect(root.querySelector(".mtrl-text-field--filled")).not.toBeNull();
  host.removeAttribute("variant");
  expect(root.querySelector(".mtrl-text-field--filled")).not.toBeNull();
  host.remove();
  await Promise.resolve();
});

describe("select field ignores text-field defaults", () => {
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

const SVG = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

const mountSelect = (): { host: SelectElement; component: SelectComponent } => {
  const host = dom.window.document.createElement("m-select") as SelectElement;
  host.setAttribute("label", "Fruit");
  const option = dom.window.document.createElement("m-select-option");
  option.setAttribute("value", "apple");
  option.textContent = "Apple";
  host.append(option);
  dom.window.document.body.append(host);
  return { host, component: (host as unknown as { component: SelectComponent }).component };
};

test("select element exposes the same optional text-field methods through its component", async () => {
  const host = dom.window.document.createElement("m-select") as SelectElement;
  host.setAttribute("label", "Fruit");
  const option = dom.window.document.createElement("m-select-option");
  option.setAttribute("value", "apple");
  option.textContent = "Apple";
  host.append(option);
  dom.window.document.body.append(host);
  try {
    const component = (host as unknown as { component: SelectComponent }).component;
    await assertReachable(component.textField);
  } finally {
    host.remove();
    await Promise.resolve();
  }
});

describe("m-select keeps the trailing click finishing step", () => {
  test("calls onTrailingClick then a trailing listener", () => {
    const calls: string[] = [];
    setComponentDefaults("text-field", {
      trailingIconLabel: "More",
      onTrailingClick: () => { calls.push("handler"); },
    });
    const { host, component } = mountSelect();
    component.textField.on("trailing", () => { calls.push("listener"); });
    const button = component.textField.trailingIcon as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    button.click();
    expect(calls).toEqual(["handler", "listener"]);
    host.remove();
  });

  test("registers onTrailingClick before setTrailingIcon supplies a label", () => {
    const calls: string[] = [];
    setComponentDefaults("text-field", { onTrailingClick: () => { calls.push("handler"); } });
    const { host, component } = mountSelect();
    component.textField.on("trailing", () => { calls.push("listener"); });
    component.textField.setTrailingIcon(SVG, "More");
    const button = component.textField.trailingIcon as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    button.click();
    expect(calls).toEqual(["handler", "listener"]);
    host.remove();
  });
});
