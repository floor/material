// SelectComponent publicly exposes `textField: TextFieldComponent`; its
// optional text-field features stay reachable through that API on the factory.
// The m-select element case lives in test/elements/select-variants.test.ts,
// the one file in this process that defines m-select.
import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createSelect from "../../../src/components/select";
import { installGlobals } from "../../dom-globals";
import { assertReachable } from "./field-methods-assert";

const setup = () => {
  const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
  const w = dom.window;
  const restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, HTMLInputElement: w.HTMLInputElement,
    HTMLButtonElement: w.HTMLButtonElement, Element: w.Element, Node: w.Node,
    Event: w.Event, MouseEvent: w.MouseEvent, KeyboardEvent: w.KeyboardEvent,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: () => {},
    ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
  });
  return { dom, w, restore };
};

const options = [{ id: "apple", text: "Apple" }, { id: "banana", text: "Banana" }];

describe("select.textField optional method surface", () => {
  test("factory select exposes leading icon, prefix, suffix, supporting text, trailing icon and counter", async () => {
    const { dom, w, restore } = setup();
    try {
      const select = createSelect({ label: "Fruit", options });
      w.document.body.appendChild(select.element);
      await assertReachable(select.textField);
      select.destroy();
    } finally {
      restore();
      dom.window.close();
    }
  });
});
