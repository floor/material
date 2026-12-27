// test/components/button/undefined-defaults.test.ts
import { installGlobals } from "../../dom-globals";
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setComponentDefaults } from "../../../src/core/config/global";
import createButton from "../../../src/components/button";
import { createBaseConfig } from "../../../src/components/button/config";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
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
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  restoreDOM = installGlobals(globals);
});
afterEach(() => restoreDOM?.());
afterAll(() => dom.window.close());

test("explicit undefined options keep built-in button defaults", () => {
  const button = createButton({
    text: "Save",
    variant: undefined,
    size: undefined,
    shape: undefined,
    disabled: undefined,
    type: undefined,
    ripple: undefined,
    rippleConfig: undefined,
  });
  try {
    expect(button.element.classList.contains("mtrl-button--filled")).toBe(true);
    expect(button.element.classList.contains("mtrl-button--s")).toBe(true);
    expect(button.element.classList.contains("mtrl-button--round")).toBe(true);
    expect(button.element.disabled).toBe(false);
    expect(button.element.type).toBe("button");
    expect(button.element.querySelector(".mtrl-ripple")).not.toBeNull();
  } finally {
    button.destroy();
  }
});

test("undefined options prefer defined global defaults over built-in defaults", () => {
  setComponentDefaults("button", { variant: "tonal", size: undefined, ariaLabel: "Save item" });
  try {
    const button = createButton({ text: "Save", variant: undefined, size: undefined, ariaLabel: undefined });
    try {
      expect(button.element.classList.contains("mtrl-button--tonal")).toBe(true);
      expect(button.element.classList.contains("mtrl-button--s")).toBe(true);
      expect(button.element.getAttribute("aria-label")).toBe("Save item");
    } finally {
      button.destroy();
    }
    const isolated = createBaseConfig({ variant: undefined, ariaLabel: undefined }, true);
    expect(isolated.variant).toBe("filled");
    expect(isolated.ariaLabel).toBeUndefined();
  } finally {
    clearGlobalDefaults();
  }
});

test("explicit values still override defaults and false stays false", () => {
  const button = createButton({
    text: "Cancel",
    variant: "outlined",
    size: "m",
    shape: "square",
    type: "submit",
    ripple: false,
  });
  try {
    expect(button.element.classList.contains("mtrl-button--outlined")).toBe(true);
    expect(button.element.classList.contains("mtrl-button--m")).toBe(true);
    expect(button.element.classList.contains("mtrl-button--square")).toBe(true);
    expect(button.element.type).toBe("submit");
    expect(button.element.querySelector(".mtrl-ripple")).toBeNull();
  } finally {
    button.destroy();
  }
});
