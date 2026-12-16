// test/elements/menu-trailing-icon.test.ts
//
// <m-menu-item trailing-icon> maps to the factory's trailing icon slot
// (#1136): rendered, decorative beside a text, and updated in place.
import { installGlobals } from "../dom-globals";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { menuItemDeclaration, menuElement } from "../../src/elements/menu";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { registerStyles } from "../../src/elements/styles";

const TAG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
const OTHER_TAG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l10 10-10 10L2 12z"/></svg>';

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
beforeAll(() => {
  restoreDOM = installGlobals(globals);
  registerStyles({ ripple: "", menu: "" });
  // Classes built for this window's HTMLElement, under tags no other file
  // defines: the shared spec memoizes its class for the first registry that
  // asks (define.ts getElement), so redefining `m-menu` here would hand the
  // factory suite's window a constructor this registry rejects
  customElements.define("trailing-icon-menu-item", createDeclarationClass(menuItemDeclaration.attributes));
  customElements.define("trailing-icon-menu", createElementClass(menuElement.spec));
});
afterAll(() => {
  dom.window.close();
  restoreDOM?.();
});

describe("<m-menu-item>.trailingIcon (#1136)", () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(async () => {
    container.remove();
    await new Promise((r) => setTimeout(r, 0));
  });

  const mountMenu = (): void => {
    container.innerHTML = `
      <button id="anchor" type="button">Actions</button>
      <trailing-icon-menu anchor="anchor">
        <trailing-icon-menu-item value="a" shortcut="⌘A" trailing-icon="${TAG.replace(/"/g, "&quot;")}">First</trailing-icon-menu-item>
        <trailing-icon-menu-item value="plain" shortcut="⌘B">Second</trailing-icon-menu-item>
      </trailing-icon-menu>`;
  };

  const shadowItem = (id: string): HTMLElement => {
    const menu = container.querySelector("trailing-icon-menu") as HTMLElement & { shadowRoot: ShadowRoot };
    return menu.shadowRoot.querySelector(`.mtrl-menu__item[data-id="${id}"]`) as HTMLElement;
  };

  test("the attribute renders the slot, decorative, before the shortcut", () => {
    mountMenu();
    const trailing = shadowItem("a").querySelector(".mtrl-menu__item-trailing-icon") as HTMLElement;
    expect(trailing).not.toBeNull();
    expect(trailing.getAttribute("aria-hidden")).toBe("true");
    expect(trailing.querySelector("svg")).not.toBeNull();
    const order = Array.from(shadowItem("a").querySelectorAll(".mtrl-menu__item-content > *"))
      .map(part => (part as HTMLElement).className);
    expect(order.indexOf("mtrl-menu__item-text")).toBeLessThan(order.indexOf("mtrl-menu__item-trailing-icon"));
    expect(order.indexOf("mtrl-menu__item-trailing-icon")).toBeLessThan(order.indexOf("mtrl-menu__item-shortcut"));
    // An item without the attribute renders no slot
    expect(shadowItem("plain").querySelector(".mtrl-menu__item-trailing-icon")).toBeNull();
  });

  test("changing or removing the attribute updates the items in place", async () => {
    mountMenu();
    const declared = container.querySelector("trailing-icon-menu-item") as HTMLElement;
    declared.setAttribute("trailing-icon", OTHER_TAG);
    await new Promise((r) => setTimeout(r, 0));
    expect(shadowItem("a").querySelector(".mtrl-menu__item-trailing-icon path")?.getAttribute("d"))
      .toBe("M12 2l10 10-10 10L2 12z");

    declared.removeAttribute("trailing-icon");    await new Promise((r) => setTimeout(r, 0));
    expect(shadowItem("a").querySelector(".mtrl-menu__item-trailing-icon")).toBeNull();
  });
});
