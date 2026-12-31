import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createExtendedFab } from "../../src/components/extended-fab";
import { createFab } from "../../src/components/fab";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { extendedFabElement } from "../../src/elements/extended-fab";
import { fabElement } from "../../src/elements/fab";
import { createElementClass } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-fab", createElementClass(fabElement.spec));
  dom.window.customElements.define("test-extended-fab", createElementClass(extendedFabElement.spec));
});

afterEach(async () => {
  clearGlobalDefaults();
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

for (const tag of ["test-fab", "test-extended-fab"]) {
  const component = tag === "test-fab" ? "fab" : "extended-fab";
  const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;

  for (const [initial, next] of [["bottom-end", ""], ["bottom-end", "top-left"], ["custom-corner", ""]]) {
    test(`${tag} clears ${initial} when position is ${next ? "changed to " + next : "removed"}`, async () => {
      const host = document.createElement(tag);
      host.setAttribute("position", initial);
      document.body.append(host);
      await Promise.resolve();
      const button = host.shadowRoot!.querySelector("button")!;
      const has = (suffix: string) => Array.from(button.classList).some(c => c.endsWith("--" + suffix));
      expect(has(initial)).toBe(true);
      if (next) host.setAttribute("position", next);
      else host.removeAttribute("position");
      await Promise.resolve();
      expect(host.shadowRoot!.querySelector("button")).toBe(button);
      expect(has(initial)).toBe(false);
      if (next) expect(has(next)).toBe(true);
    });
  }

  test(`${tag} corrects a position containing a space`, async () => {
    const host = document.createElement(tag);
    host.setAttribute("aria-label", "Save");
    host.setAttribute("position", "bottom right");
    document.body.append(host);
    await Promise.resolve();
    const button = host.shadowRoot!.querySelector("button")!;
    const bottom = Array.from(button.classList).find(name => name.endsWith("--bottom"))!;
    expect(button.classList.contains(bottom)).toBe(true);
    expect(button.classList.contains("right")).toBe(true);
    host.setAttribute("position", "bottom-right");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(button.classList.contains(bottom + "-right")).toBe(true);
    expect(button.classList.contains(bottom)).toBe(false);
    expect(button.classList.contains("right")).toBe(false);
  });

  test(`${component} setPosition clears both tokens of a malformed initial position`, () => {
    const create = tag === "test-fab" ? createFab : createExtendedFab;
    const fab = create({ ariaLabel: "Save", position: "bottom right" });
    try {
      const { classList } = fab.element;
      const bottom = Array.from(classList).find(name => name.endsWith("--bottom"))!;
      expect(classList.contains(bottom)).toBe(true);
      expect(classList.contains("right")).toBe(true);
      expect(() => fab.setPosition("bottom-right")).not.toThrow();
      expect(classList.contains(bottom + "-right")).toBe(true);
      expect(classList.contains(bottom)).toBe(false);
      expect(classList.contains("right")).toBe(false);
    } finally {
      fab.destroy();
    }
  });

  test(`${tag} replaces a logical position and restores the configured default`, async () => {
    setDefaults(component, { position: "bottom-end" });
    const host = document.createElement(tag);
    document.body.append(host);
    await Promise.resolve();
    const button = host.shadowRoot!.querySelector("button")!;
    const has = (suffix: string) => Array.from(button.classList).some(c => c.endsWith("--" + suffix));
    expect(has("bottom-end")).toBe(true);
    host.setAttribute("position", "top-left");
    await Promise.resolve();
    expect(has("bottom-end")).toBe(false);
    expect(has("top-left")).toBe(true);
    host.removeAttribute("position");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(has("bottom-end")).toBe(true);
    expect(has("top-left")).toBe(false);
    host.setAttribute("position", "top-start");
    await Promise.resolve();
    expect(has("bottom-end")).toBe(false);
    expect(has("top-start")).toBe(true);
  });

  test(`${component} setPosition preserves the placement class`, () => {
    const create = tag === "test-fab" ? createFab : createExtendedFab;
    const fab = create({ ariaLabel: "Save", placement: "bottom-end", position: "top-start" });
    try {
      const has = (suffix: string) => Array.from(fab.element.classList).some(c => c.endsWith("--" + suffix));
      expect(has("bottom-end")).toBe(true);
      fab.setPosition("bottom-end");
      fab.setPosition("top-start");
      fab.setPosition("top-left");
      expect(has("bottom-end")).toBe(true);
      expect(has("top-start")).toBe(false);
      expect(has("top-left")).toBe(true);
    } finally {
      fab.destroy();
    }
  });

  test(`${tag} updates position without replacing the button`, async () => {
    const host = document.createElement(tag);
    host.setAttribute("position", "bottom-right");
    host.setAttribute("aria-label", "Save");
    document.body.append(host);
    await Promise.resolve();
    const button = host.shadowRoot!.querySelector("button")!;
    const has = (suffix: string) => Array.from(button.classList).some(c => c.endsWith("--" + suffix));
    button.focus();
    expect(has("bottom-right")).toBe(true);

    host.setAttribute("position", "top-left");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(host.shadowRoot!.activeElement).toBe(button);
    expect(has("top-left")).toBe(true);
    expect(has("bottom-right")).toBe(false);

    host.removeAttribute("position");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(host.shadowRoot!.activeElement).toBe(button);
    expect(has("top-left")).toBe(false);
    expect(has("")).toBe(false);
  });

  test(`${tag} respects explicit placement when position changes`, async () => {
    const host = document.createElement(tag);
    host.setAttribute("aria-label", "Save");
    host.setAttribute("placement", "none");
    host.setAttribute("position", "bottom-right");
    document.body.append(host);
    await Promise.resolve();
    const button = host.shadowRoot!.querySelector("button")!;
    const classes = button.className;

    host.setAttribute("position", "top-left");
    await Promise.resolve();
    expect(host.shadowRoot!.querySelector("button")).toBe(button);
    expect(button.className).toBe(classes);

    host.removeAttribute("placement");
    await Promise.resolve();
    const restored = host.shadowRoot!.querySelector("button")!;
    expect(Array.from(restored.classList).some(c => c.endsWith("--top-left"))).toBe(true);
  });

  test(`${tag} restores the component-default position when position is removed and clears it on an empty string`, async () => {
    setDefaults(component, { position: "bottom-right" });
    try {
      const host = document.createElement(tag);
      host.setAttribute("aria-label", "Save");
      host.setAttribute("position", "top-left");
      document.body.append(host);
      await Promise.resolve();
      const button = host.shadowRoot!.querySelector("button")!;
      const has = (suffix: string) => Array.from(button.classList).some(c => c.endsWith("--" + suffix));
      button.focus();
      expect(has("top-left")).toBe(true);

      host.removeAttribute("position");
      await Promise.resolve();
      expect(host.shadowRoot!.querySelector("button")).toBe(button);
      expect(host.shadowRoot!.activeElement).toBe(button);
      expect(has("bottom-right")).toBe(true);
      expect(has("top-left")).toBe(false);

      host.setAttribute("position", "");
      await Promise.resolve();
      expect(host.shadowRoot!.querySelector("button")).toBe(button);
      expect(host.shadowRoot!.activeElement).toBe(button);
      expect(has("bottom-right")).toBe(false);
      expect(has("top-left")).toBe(false);
      host.remove();
    } finally {
      clearGlobalDefaults();
    }
  });

  for (const placement of ["bottom-end", "none"] as const) {
    test(`${tag} keeps component-default placement ${placement} when position changes`, async () => {
      setDefaults(component, { placement });
      try {
        const host = document.createElement(tag);
        host.setAttribute("aria-label", "Save");
        document.body.append(host);
        await Promise.resolve();
        const button = host.shadowRoot!.querySelector("button")!;
        const has = (suffix: string) => Array.from(button.classList).some(c => c.endsWith("--" + suffix));
        expect(has(placement === "none" ? "bottom-end" : placement)).toBe(placement !== "none");

        host.setAttribute("position", "top-left");
        await Promise.resolve();
        expect(host.shadowRoot!.querySelector("button")).toBe(button);
        expect(has("top-left")).toBe(false);
        expect(has("bottom-end")).toBe(placement === "bottom-end");

        host.setAttribute("position", "bottom-left");
        await Promise.resolve();
        expect(host.shadowRoot!.querySelector("button")).toBe(button);
        expect(has("bottom-left")).toBe(false);
        expect(has("bottom-end")).toBe(placement === "bottom-end");
        host.remove();
      } finally {
        clearGlobalDefaults();
      }
    });
  }
}
