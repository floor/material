import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createIconButton from "../../src/components/icon-button";
import { createElementClass } from "../../src/elements/define";
import { iconButtonElement, type IconButtonElement } from "../../src/elements/icon-button";
import { registerStyles } from "../../src/elements/styles";

const ROOT = "mtrl-icon-button";
const ALLOWED_MODIFIERS = new Set([
  `${ROOT}--filled`,
  `${ROOT}--tonal`,
  `${ROOT}--outlined`,
  `${ROOT}--standard`,
  `${ROOT}--xs`,
  `${ROOT}--s`,
  `${ROOT}--m`,
  `${ROOT}--l`,
  `${ROOT}--xl`,
  `${ROOT}--round`,
  `${ROOT}--square`,
  `${ROOT}--narrow`,
  `${ROOT}--default`,
  `${ROOT}--wide`,
]);

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

let tag: string;

const modifiersOf = (el: HTMLElement): string[] =>
  [...el.classList].filter((cls) => cls.startsWith(`${ROOT}--`));

const strayModifiersOf = (el: HTMLElement): string[] =>
  modifiersOf(el).filter((cls) => !ALLOWED_MODIFIERS.has(cls));

const innerButton = (el: IconButtonElement): HTMLButtonElement => {
  const button = el.shadowRoot?.querySelector("button");
  if (!button) throw new Error("Expected inner <button>");
  return button;
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", "icon-button": "" });
  tag = "test-icon-button-normalize";
  dom.window.customElements.define(tag, createElementClass(iconButtonElement.spec));
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
  dom.window.close();
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

describe("<m-icon-button> modifier normalization (#2453)", () => {
  test("normalizes empty and unknown attributes at creation", () => {
    const unknown = document.createElement(tag) as IconButtonElement;
    unknown.setAttribute("variant", "bogus");
    unknown.setAttribute("size", "bogus");
    unknown.setAttribute("shape", "bogus");
    unknown.setAttribute("width", "bogus");
    document.body.append(unknown);

    const unknownBtn = innerButton(unknown);
    expect(strayModifiersOf(unknownBtn)).toEqual([]);
    expect(unknownBtn.classList.contains(`${ROOT}--standard`)).toBe(true);
    expect(unknownBtn.classList.contains(`${ROOT}--s`)).toBe(true);
    expect(unknownBtn.classList.contains(`${ROOT}--round`)).toBe(true);
    expect(unknownBtn.classList.contains(`${ROOT}--narrow`)).toBe(false);
    expect(unknownBtn.classList.contains(`${ROOT}--wide`)).toBe(false);

    const empty = document.createElement(tag) as IconButtonElement;
    empty.setAttribute("variant", "");
    empty.setAttribute("size", "");
    empty.setAttribute("shape", "");
    empty.setAttribute("width", "");
    document.body.append(empty);

    const emptyBtn = innerButton(empty);
    expect(strayModifiersOf(emptyBtn)).toEqual([]);
    expect(emptyBtn.classList.contains(`${ROOT}--standard`)).toBe(true);
    expect(emptyBtn.classList.contains(`${ROOT}--s`)).toBe(true);
    expect(emptyBtn.classList.contains(`${ROOT}--round`)).toBe(true);
    expect(emptyBtn.classList.contains(`${ROOT}--narrow`)).toBe(false);
    expect(emptyBtn.classList.contains(`${ROOT}--wide`)).toBe(false);
  });

  test("normalizes live attribute updates and removals in place without stray classes", () => {
    const el = document.createElement(tag) as IconButtonElement;
    document.body.append(el);
    const btn = innerButton(el);

    el.setAttribute("variant", "bogus");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--standard`)).toBe(true);
    el.setAttribute("variant", "filled");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--filled`)).toBe(true);
    el.removeAttribute("variant");
    expect(btn.classList.contains(`${ROOT}--standard`)).toBe(true);
    expect(btn.classList.contains(`${ROOT}--filled`)).toBe(false);

    el.setAttribute("size", "");
    expect(strayModifiersOf(btn)).toEqual([]);
    el.setAttribute("size", "m");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--m`)).toBe(true);
    el.removeAttribute("size");
    expect(btn.classList.contains(`${ROOT}--m`)).toBe(false);

    el.setAttribute("shape", "triangle");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--round`)).toBe(true);
    el.setAttribute("shape", "square");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--square`)).toBe(true);
    el.removeAttribute("shape");
    expect(btn.classList.contains(`${ROOT}--round`)).toBe(true);
    expect(btn.classList.contains(`${ROOT}--square`)).toBe(false);

    el.setAttribute("width", "huge");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--narrow`)).toBe(false);
    expect(btn.classList.contains(`${ROOT}--wide`)).toBe(false);
    el.setAttribute("width", "wide");
    expect(strayModifiersOf(btn)).toEqual([]);
    expect(btn.classList.contains(`${ROOT}--wide`)).toBe(true);
    el.removeAttribute("width");
    expect(btn.classList.contains(`${ROOT}--wide`)).toBe(false);

    expect(innerButton(el)).toBe(btn);
  });

  test("normalizes API setters and getters on createIconButton", () => {
    const button = createIconButton({
      ariaLabel: "More",
      variant: "bogus" as never,
      size: "bogus" as never,
      shape: "bogus" as never,
      width: "bogus" as never,
    });
    try {
      expect(strayModifiersOf(button.element)).toEqual([]);
      expect(button.getVariant()).toBe("standard");
      expect(button.getSize()).toBe("s");
      expect(button.getShape()).toBe("round");
      expect(button.getWidth()).toBe("default");

      button.setVariant("bogus").setSize("").setShape("triangle").setWidth("huge");
      expect(strayModifiersOf(button.element)).toEqual([]);
      expect(button.getVariant()).toBe("standard");
      expect(button.getSize()).toBe("s");
      expect(button.getShape()).toBe("round");
      expect(button.getWidth()).toBe("default");
    } finally {
      button.destroy();
    }
  });
});
