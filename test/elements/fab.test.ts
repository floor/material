// test/elements/fab.test.ts
// An empty aria-label on <m-fab> is no name, so the inner button gets no
// aria-label attribute, as when the author leaves it out.
import { installGlobals } from "../dom-globals";
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
const globals = {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element, Node: dom.window.Node, Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent, CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver, customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};

import { defineFab } from "../../src/elements/fab";
import { registerStyles } from "../../src/elements/styles";

let restoreDOM: (() => void) | undefined;
afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  registerStyles({ ripple: "", fab: "" });
  defineFab();
});
afterEach(async () => {
  try {
    document.body.replaceChildren();
    // Disconnected elements finish teardown in a microtask.
    await Promise.resolve();
  } finally {
    restoreDOM?.();
  }
});

const innerButton = (label: string | null): HTMLButtonElement => {
  const host = document.createElement("m-fab");
  if (label !== null) host.setAttribute("aria-label", label);
  document.body.append(host);
  return host.shadowRoot!.querySelector("button")!;
};

describe("<m-fab> aria-label", () => {
  test("an empty label is left off the inner button", () => {
    expect(innerButton("").hasAttribute("aria-label")).toBe(false);
  });

  test("no label leaves the attribute off", () => {
    expect(innerButton(null).hasAttribute("aria-label")).toBe(false);
  });

  test("a label is passed on unchanged", () => {
    expect(innerButton("Compose").getAttribute("aria-label")).toBe("Compose");
  });
});
