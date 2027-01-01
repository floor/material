import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineElement, type ElementHost } from "../../src/elements/define";

test.each([
  ["false", false],
  ["nothing", undefined],
  ["true", true],
] as const)("an attribute update returning %s", (_, result) => {
  const { window } = new JSDOM("<!doctype html><body></body>");
  const { document } = window;
  const globals = {
    window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
    MutationObserver: window.MutationObserver,
  };
  const previous = new Map<string, PropertyDescriptor | undefined>();
  try {
    for (const [key, value] of Object.entries(globals)) {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    const definition = defineElement({
      name: "update-probe",
      styles: [],
      create: config => ({ element: document.createElement("div"), value: config.label, destroy() {} }),
      attributes: { label: { type: "string", config: "label", update: () => result } },
    });
    window.customElements.define("test-update-probe", definition.element);
    const host = document.createElement("test-update-probe") as unknown as ElementHost<ReturnType<typeof definition.spec.create>>;
    host.setAttribute("label", "first");
    document.body.append(host as unknown as Node);
    const first = host.component!;
    expect(first.value).toBe("first");
    host.setAttribute("label", "second");
    if (result === false) {
      expect(host.component).not.toBe(first);
      expect(host.component!.value).toBe("second");
    } else {
      expect(host.component).toBe(first);
    }
  } finally {
    document.body.replaceChildren();
    window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
