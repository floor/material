import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createIconButton from "../../src/components/icon-button";
import { createElementClass } from "../../src/elements/define";
import { iconButtonElement, type IconButtonElement } from "../../src/elements/icon-button";
import { registerStyles } from "../../src/elements/styles";

const OLD_ICON = '<svg data-id="old" viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>';
const NEW_ICON = '<svg data-id="new" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>';
const SEL_ICON = '<svg data-id="sel" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';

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

const currentIconId = (el: HTMLElement | ShadowRoot): string | null =>
  el.querySelector("svg")?.getAttribute("data-id") ?? null;

const createToggleElement = (attrs: Record<string, string | boolean>): IconButtonElement => {
  const el = document.createElement(tag) as IconButtonElement;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === true) el.setAttribute(name, "");
    else if (typeof value === "string") el.setAttribute(name, value);
  }
  document.body.append(el);
  return el;
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", "icon-button": "" });
  tag = "test-icon-button-toggle-icon";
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

describe("<m-icon-button> toggle icon updates (#2452)", () => {
  test("updating icon while selected preserves selected-icon and deselect() shows the new icon", () => {
    const el = createToggleElement({
      toggle: true,
      selected: true,
      icon: OLD_ICON,
      "selected-icon": SEL_ICON,
    });
    const root = el.shadowRoot!;
    expect(currentIconId(root)).toBe("sel");

    el.setAttribute("icon", NEW_ICON);
    expect(currentIconId(root)).toBe("sel");

    el.deselect();
    expect(currentIconId(root)).toBe("new");

    el.select();
    expect(currentIconId(root)).toBe("sel");
  });

  test("emptying or removing icon while selected with selected-icon clears icon on deselect()", () => {
    const el = createToggleElement({
      toggle: true,
      selected: true,
      icon: OLD_ICON,
      "selected-icon": SEL_ICON,
    });
    const root = el.shadowRoot!;
    expect(currentIconId(root)).toBe("sel");

    el.setAttribute("icon", "");
    expect(currentIconId(root)).toBe("sel");

    el.deselect();
    expect(currentIconId(root)).toBeNull();
    expect(root.querySelector(".mtrl-icon-button__icon")).toBeNull();

    el.select();
    expect(currentIconId(root)).toBe("sel");

    el.removeAttribute("icon");
    expect(currentIconId(root)).toBe("sel");

    el.deselect();
    expect(currentIconId(root)).toBeNull();
  });

  test("emptying or removing icon while selected without selected-icon removes the visible icon", () => {
    const el = createToggleElement({
      toggle: true,
      selected: true,
      icon: OLD_ICON,
    });
    const root = el.shadowRoot!;
    expect(currentIconId(root)).toBe("old");

    el.setAttribute("icon", "");
    expect(currentIconId(root)).toBeNull();

    el.deselect();
    expect(currentIconId(root)).toBeNull();

    el.select();
    el.setAttribute("icon", NEW_ICON);
    expect(currentIconId(root)).toBe("new");

    el.removeAttribute("icon");
    expect(currentIconId(root)).toBeNull();

    el.deselect();
    expect(currentIconId(root)).toBeNull();
  });

  test("iconButton.icon.setIcon updates toggle state for both non-empty and empty strings", () => {
    const button = createIconButton({
      ariaLabel: "Favorite",
      toggle: true,
      selected: true,
      icon: OLD_ICON,
      selectedIcon: SEL_ICON,
    });
    try {
      expect(currentIconId(button.element)).toBe("sel");

      button.icon.setIcon(NEW_ICON);
      expect(currentIconId(button.element)).toBe("sel");

      button.deselect();
      expect(currentIconId(button.element)).toBe("new");

      button.select();
      expect(currentIconId(button.element)).toBe("sel");

      button.icon.setIcon("");
      expect(currentIconId(button.element)).toBe("sel");

      button.deselect();
      expect(currentIconId(button.element)).toBeNull();
    } finally {
      button.destroy();
    }
  });

  test("updating icon while unselected or non-toggle updates immediately", () => {
    const toggle = createToggleElement({
      toggle: true,
      icon: OLD_ICON,
      "selected-icon": SEL_ICON,
    });
    expect(currentIconId(toggle.shadowRoot!)).toBe("old");
    toggle.setAttribute("icon", NEW_ICON);
    expect(currentIconId(toggle.shadowRoot!)).toBe("new");
    toggle.select();
    expect(currentIconId(toggle.shadowRoot!)).toBe("sel");
    toggle.deselect();
    expect(currentIconId(toggle.shadowRoot!)).toBe("new");

    const plain = createToggleElement({ icon: OLD_ICON });
    expect(currentIconId(plain.shadowRoot!)).toBe("old");
    plain.setAttribute("icon", NEW_ICON);
    expect(currentIconId(plain.shadowRoot!)).toBe("new");
    plain.removeAttribute("icon");
    expect(currentIconId(plain.shadowRoot!)).toBeNull();
  });
});
