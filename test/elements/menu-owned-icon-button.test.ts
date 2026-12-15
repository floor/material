import { installGlobals } from "../dom-globals";
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineMenu, type MenuElement } from "../../src/elements/menu";
import { registerStyles } from "../../src/elements/styles";

const MORE_ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>';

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
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};

let restoreDOM: (() => void) | undefined;
afterAll(() => dom.window.close());

describe("<m-menu>.openerIconButton (#1135)", () => {
  let container: HTMLElement;

  beforeEach(() => {
    restoreDOM = installGlobals(globals);
    registerStyles({ ripple: "", menu: "" });
    defineMenu();
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(async () => {
    container.remove();
    await new Promise((r) => setTimeout(r, 0));
    restoreDOM?.();
  });

  test("creates owned button, takes precedence over anchor, and restores anchor when cleared", () => {
    const anchor = document.createElement("button");
    anchor.id = "ext-anchor";
    anchor.type = "button";
    anchor.textContent = "External";
    container.append(anchor);

    const el = document.createElement("m-menu") as MenuElement;
    el.setAttribute("anchor", "ext-anchor");
    el.innerHTML = '<m-menu-item value="edit">Edit</m-menu-item>';
    container.append(el);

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

    // Clearing restores the external anchor
    el.openerIconButton = null;
    expect(el.shadowRoot?.querySelector("button")).toBeNull();
    expect(el.anchor).toBe(anchor);
  });

  test("replacing and clearing openerIconButton while open syncs aria-expanded and active state", () => {
    const anchor = document.createElement("button");
    anchor.id = "ext-anchor-open";
    anchor.type = "button";
    anchor.textContent = "External";
    container.append(anchor);

    const el = document.createElement("m-menu") as MenuElement;
    el.setAttribute("anchor", "ext-anchor-open");
    el.innerHTML = '<m-menu-item value="edit">Edit</m-menu-item>';
    container.append(el);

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
