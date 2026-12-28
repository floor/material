import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineSplitButton } from "../../src/elements/split-button";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

let restoreDOM: () => void;
beforeAll(() => {
  const { window } = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  restoreDOM = installGlobals({
    window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element,
    Node: window.Node, Event: window.Event, CustomEvent: window.CustomEvent,
    MutationObserver: window.MutationObserver, customElements: window.customElements,
    getComputedStyle: window.getComputedStyle.bind(window),
  }, () => window.close());
  registerStyles({ ripple: "", progress: "", button: "", menu: "", "split-button": "" });
  defineSplitButton();
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});
afterAll(() => restoreDOM());

for (const attr of ["trailing-label", "group-label"]) {
  test(`changing and removing ${attr} preserves both buttons and focus`, () => {
    const host = document.createElement("m-split-button");
    host.setAttribute("label", "Save");
    host.setAttribute("trailing-label", "More save options");
    host.setAttribute("group-label", "Save actions");
    document.body.append(host);

    const root = host.shadowRoot!;
    const [leading, trailing] = root.querySelectorAll("button");
    const group = root.querySelector('[role="group"]')!;
    trailing.focus();
    const checkLabels = (trailingLabel: string, groupLabel: string | null) => {
      const buttons = root.querySelectorAll("button");
      expect(buttons[0] === leading).toBe(true);
      expect(buttons[1] === trailing).toBe(true);
      expect(root.activeElement).toBe(trailing);
      expect(trailing.getAttribute("aria-label")).toBe(trailingLabel);
      expect(group.getAttribute("aria-label")).toBe(groupLabel);
    };

    checkLabels("More save options", "Save actions");
    host.setAttribute(attr, "Options");
    checkLabels(attr === "trailing-label" ? "Options" : "More save options", attr === "group-label" ? "Options" : "Save actions");
    host.removeAttribute(attr);
    checkLabels(attr === "trailing-label" ? "More options" : "More save options", attr === "group-label" ? null : "Save actions");
  });
}
