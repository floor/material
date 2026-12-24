import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineSelect, type SelectElement } from "../../src/elements/select";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

test("the select element maps filled, outlined and baseline to the text field's variants", async () => {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  const w = dom.window;
  const restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, Event: w.Event,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  try {
    Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
    registerStyles({ "text-field": "", menu: "", select: "" });
    defineSelect();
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
  } finally {
    restore();
    w.close();
  }
});
