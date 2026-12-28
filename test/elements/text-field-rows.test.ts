// test/elements/text-field-rows.test.ts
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

import { defineTextField, textFieldElement } from "../../src/elements/text-field";
import { registerStyles } from "../../src/elements/styles";

let restoreDOM: (() => void) | undefined;
let messages: string[];
let formValues: unknown[][];
let previousMode: string | undefined;
let originalWarn: typeof console.warn;

afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  formValues = [];
  // jsdom's ElementInternals has no form methods; the field is form-associated.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", {
    configurable: true,
    value: () => ({
      setFormValue: (...args: unknown[]) => { formValues.push(args); },
      setValidity() {},
      validity: { valid: true, customError: false },
      form: null,
    }),
  });
  registerStyles({ ripple: "", "text-field": "" });
  defineTextField();
  previousMode = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  originalWarn = console.warn;
  messages = [];
  console.warn = (...args: unknown[]) => { messages.push(args.map(String).join(" ")); };
});
afterEach(async () => {
  try {
    console.warn = originalWarn;
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
    document.body.replaceChildren();
    await Promise.resolve();
  } finally {
    restoreDOM?.();
  }
});

const root = (host: Element): HTMLElement => host.shadowRoot!.querySelector(".mtrl-text-field") as HTMLElement;
const rowsClass = "mtrl-text-field--rows";
const maxRowsClass = "mtrl-text-field--max-rows";
const rowsVar = "--mtrl-text-field-rows";
const maxRowsVar = "--mtrl-text-field-max-rows";

describe("<m-text-field>: rows and max-rows", () => {
  test("`rows` and `max-rows` map to rows and maxRows and update live", () => {
    type Attribute = { type: string; config?: string; update?: unknown };
    const attributes = textFieldElement.spec.attributes as Record<string, Attribute>;
    expect(attributes.rows).toMatchObject({ type: "number", config: "rows" });
    expect(attributes["max-rows"]).toMatchObject({ type: "number", config: "maxRows" });
    expect(typeof attributes.rows.update).toBe("function");
    expect(typeof attributes["max-rows"].update).toBe("function");
  });

  test("attributes apply rows and max-rows at creation and change live", async () => {
    const host = document.createElement("m-text-field");
    host.setAttribute("type", "multiline");
    host.setAttribute("rows", "3");
    document.body.append(host);
    await Promise.resolve();
    expect(root(host).classList.contains(rowsClass)).toBe(true);
    expect(root(host).style.getPropertyValue(rowsVar)).toBe("3");
    expect(root(host).classList.contains(maxRowsClass)).toBe(false);

    host.setAttribute("max-rows", "2");
    await Promise.resolve();
    expect(root(host).classList.contains(rowsClass)).toBe(true);
    expect(root(host).classList.contains(maxRowsClass)).toBe(false);
    expect(root(host).style.getPropertyValue(rowsVar)).toBe("3");
    expect(root(host).style.getPropertyValue(maxRowsVar)).toBe("");
    expect(messages.some((message) => message.includes("rows wins"))).toBe(true);

    host.setAttribute("rows", "5");
    await Promise.resolve();
    expect(root(host).style.getPropertyValue(rowsVar)).toBe("5");

    host.removeAttribute("rows");
    await Promise.resolve();
    expect(root(host).classList.contains(rowsClass)).toBe(false);
    expect(root(host).style.getPropertyValue(rowsVar)).toBe("");
    expect(root(host).classList.contains(maxRowsClass)).toBe(true);
    expect(root(host).style.getPropertyValue(maxRowsVar)).toBe("2");

    host.removeAttribute("max-rows");
    await Promise.resolve();
    expect(root(host).classList.contains(maxRowsClass)).toBe(false);
    expect(root(host).style.getPropertyValue(maxRowsVar)).toBe("");
  });

  test("invalid attributes are ignored with a warning", async () => {
    const host = document.createElement("m-text-field");
    host.setAttribute("type", "multiline");
    host.setAttribute("rows", "abc");
    document.body.append(host);
    await Promise.resolve();
    expect(root(host).classList.contains(rowsClass)).toBe(false);
    expect(messages.some((message) => message.includes("rows must be a positive integer"))).toBe(true);

    messages.length = 0;
    host.setAttribute("rows", "0");
    await Promise.resolve();
    expect(root(host).classList.contains(rowsClass)).toBe(false);
    expect(messages.some((message) => message.includes("rows must be a positive integer"))).toBe(true);

    messages.length = 0;
    host.setAttribute("max-rows", "1.5");
    await Promise.resolve();
    expect(root(host).classList.contains(maxRowsClass)).toBe(false);
    expect(messages.some((message) => message.includes("maxRows must be a positive integer"))).toBe(true);
  });

  test("a single-line element ignores rows and max-rows with a warning", async () => {
    const host = document.createElement("m-text-field");
    host.setAttribute("rows", "2");
    host.setAttribute("max-rows", "3");
    document.body.append(host);
    await Promise.resolve();
    expect(root(host).classList.contains(rowsClass)).toBe(false);
    expect(root(host).classList.contains(maxRowsClass)).toBe(false);
    expect(messages.some((message) => message.includes("only to multiline"))).toBe(true);
  });
});

describe("<m-text-field>: text to number and date", () => {
  const matches = dom.window.Element.prototype.matches;
  beforeEach(() => {
    // jsdom matches autofill selectors on every input.
    dom.window.Element.prototype.matches = function (selector: string) {
      if (selector === ":-webkit-autofill" || selector === ":autofill" || selector === ":autofill, :-webkit-autofill") return false;
      return matches.call(this, selector);
    };
  });
  afterEach(() => { dom.window.Element.prototype.matches = matches; });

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
