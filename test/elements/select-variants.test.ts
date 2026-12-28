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
    const native = w.getComputedStyle.bind(w);
    globalThis.getComputedStyle = ((element: Element, pseudo?: string) => {
      const style = native(element, pseudo);
      if (pseudo) return style;
      return new Proxy(style, {
        get(target, prop, receiver) {
          if (prop !== "direction") return Reflect.get(target, prop, receiver);
          const specified = (node: Node | null): string => {
            if (node instanceof w.HTMLElement && node.style.direction) return node.style.direction;
            if (node?.parentElement) return specified(node.parentElement);
            const rootNode = node?.getRootNode();
            if (rootNode && rootNode !== node && "host" in rootNode) return specified((rootNode as ShadowRoot).host);
            return "";
          };
          return specified(element) || Reflect.get(target, prop, receiver);
        },
      });
    }) as typeof w.getComputedStyle;
    const raised = w.document.createElement("m-select") as SelectElement;
    raised.setAttribute("data-mtrl-ssr", "");
    raised.setAttribute("label", "Fruit");
    raised.setAttribute("value", "apple");
    raised.style.direction = "rtl";
    const chosen = w.document.createElement("m-select-option");
    chosen.setAttribute("value", "apple");
    chosen.textContent = "Apple";
    raised.append(chosen);
    w.document.body.append(raised);
    const field = raised.shadowRoot!.querySelector(".mtrl-text-field")!;
    expect(field.classList.contains("mtrl-text-field--rtl")).toBe(true);
    expect(field.getAttribute("data-mtrl-dir")).toBe("rtl");
    raised.remove();
    host.remove();
    await Promise.resolve();
  } finally {
    restore();
    w.close();
  }
});
