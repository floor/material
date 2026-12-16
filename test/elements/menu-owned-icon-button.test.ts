import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { menuElement, menuItemDeclaration, type MenuElement } from "../../src/elements/menu";
import { registerStyles } from "../../src/elements/styles";

const MORE_ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>';
const TAG = "test-menu-owned-icon-button";
const ITEM_TAG = "test-menu-owned-icon-button-item";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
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
  registerStyles({ ripple: "", menu: "" });
  if (!dom.window.customElements.get(ITEM_TAG)) {
    dom.window.customElements.define(ITEM_TAG, createDeclarationClass(menuItemDeclaration.attributes));
  }
  if (!dom.window.customElements.get(TAG)) {
    dom.window.customElements.define(TAG, createElementClass(menuElement.spec));
  }
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
  dom.window.close();
});

describe("<m-menu>.openerIconButton (#1135)", () => {
  afterEach(async () => {
    dom.window.document.body.replaceChildren();
    await new Promise((r) => setTimeout(r, 0));
  });

  test("creates owned button, takes precedence over anchor, and restores anchor when cleared", () => {
    const anchor = document.createElement("button");
    anchor.id = "ext-anchor";
    anchor.type = "button";
    anchor.textContent = "External";
    document.body.append(anchor);

    const el = document.createElement(TAG) as MenuElement;
    el.setAttribute("anchor", "ext-anchor");
    el.innerHTML = `<${ITEM_TAG} value="edit">Edit</${ITEM_TAG}>`;
    document.body.append(el);

    expect(el.anchor).toBe(anchor);
    expect(el.shadowRoot?.querySelector("button")).toBeNull();

    el.openerIconButton = {
      icon: MORE_ICON,
      label: "Element actions",
      selected: true,
    };

    const ownedBtn = el.shadowRoot?.querySelector("button");
    expect(ownedBtn).not.toBeNull();
    expect(ownedBtn?.getAttribute("aria-label")).toBe("Element actions");
    expect(ownedBtn?.classList.contains("mtrl-menu__opener--selected")).toBe(true);
    expect(ownedBtn?.querySelector("svg")).not.toBeNull();
    expect(el.anchor).toBeNull();

    el.openerIconButton = null;
    expect(el.shadowRoot?.querySelector("button")).toBeNull();
    expect(el.anchor).toBe(anchor);
  });

  test("replacing and clearing openerIconButton while open syncs aria-expanded and active state", () => {
    const anchor = document.createElement("button");
    anchor.id = "ext-anchor-open";
    anchor.type = "button";
    anchor.textContent = "External";
    document.body.append(anchor);

    const el = document.createElement(TAG) as MenuElement;
    el.setAttribute("anchor", "ext-anchor-open");
    el.innerHTML = `<${ITEM_TAG} value="edit">Edit</${ITEM_TAG}>`;
    document.body.append(el);

    el.openerIconButton = { icon: MORE_ICON, label: "First" };
    el.show();
    const firstBtn = el.shadowRoot?.querySelector("button");
    expect(firstBtn?.getAttribute("aria-expanded")).toBe("true");

    el.openerIconButton = { icon: MORE_ICON, label: "Second" };
    const secondBtn = el.shadowRoot?.querySelector("button");
    expect(secondBtn?.getAttribute("aria-label")).toBe("Second");
    expect(secondBtn?.getAttribute("aria-expanded")).toBe("true");
    expect(secondBtn?.classList.contains("mtrl-menu__opener--active")).toBe(true);

    el.openerIconButton = null;
    expect(el.shadowRoot?.querySelector("button")).toBeNull();
    expect(anchor.getAttribute("aria-expanded")).toBe("true");
    expect(anchor.classList.contains("mtrl-menu__opener--active")).toBe(true);
  });
});
