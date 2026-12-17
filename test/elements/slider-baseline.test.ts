import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineSlider, type SliderElement } from "../../src/elements/slider";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

test("the slider element reflects baseline style and keeps its live value when switching", async () => {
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
    registerStyles({ slider: "", ripple: "" });
    defineSlider();
    const host = w.document.createElement("m-slider") as SliderElement;
    host.setAttribute("variant", "baseline");
    host.setAttribute("value", "20");
    w.document.body.append(host);
    const root = host.shadowRoot!;
    expect(root.querySelector(".mtrl-slider--baseline")).not.toBeNull();
    host.value = 40;
    host.removeAttribute("variant");
    expect(root.querySelector(".mtrl-slider--baseline")).toBeNull();
    expect(host.value).toBe(40);
    host.remove();
    await Promise.resolve();
  } finally {
    restore();
    w.close();
  }
});
