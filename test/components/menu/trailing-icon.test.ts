// test/components/menu/trailing-icon.test.ts
//
// The item's dedicated trailing icon slot (#1136): where it renders, what it
// is to assistive technology, and what stays the same without it.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.ResizeObserver = class { observe() {} disconnect() {} unwatch() {} unobserve() {} };

import createMenu from "../../../src/components/menu";

const TAG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
const OTHER_TAG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l10 10-10 10L2 12z"/></svg>';

describe("menu item trailing icon (#1136)", () => {
  let opener: HTMLButtonElement;
  let menu: ReturnType<typeof createMenu>;

  beforeEach(() => {
    document.body.innerHTML = "";
    opener = document.createElement("button");
    opener.textContent = "Edit";
    document.body.appendChild(opener);
  });

  afterEach(() => {
    menu?.destroy();
    document.body.innerHTML = "";
  });

  const item = (id: string): HTMLElement =>
    menu.element.querySelector(`.mtrl-menu__item[data-id="${id}"]`) as HTMLElement;

  test("renders between the label and the shortcut, as the anatomy orders them", () => {
    menu = createMenu({
      opener,
      items: [{ id: "a", text: "First", icon: TAG, trailingIcon: TAG, shortcut: "⌘A" }],
    });
    const row = item("a");
    const parts = Array.from(row.querySelectorAll(".mtrl-menu__item-content > *"));
    const classes = parts.map(part => (part as HTMLElement).className);
    expect(classes).toContain("mtrl-menu__item-icon");
    expect(classes.indexOf("mtrl-menu__item-icon")).toBeLessThan(classes.indexOf("mtrl-menu__item-text"));
    // The trailing slot sits after the label and before the trailing text
    expect(classes.indexOf("mtrl-menu__item-text")).toBeLessThan(classes.indexOf("mtrl-menu__item-trailing-icon"));
    expect(classes.indexOf("mtrl-menu__item-trailing-icon")).toBeLessThan(classes.indexOf("mtrl-menu__item-shortcut"));
    // The markup is trusted, as the leading icon's is
    expect(row.querySelector(".mtrl-menu__item-trailing-icon svg")?.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  test("is decorative beside a text, and names an item that has none", () => {
    menu = createMenu({
      opener,
      items: [
        { id: "a", text: "First", trailingIcon: TAG },
        { id: "b", text: "", trailingIcon: TAG },
      ],
    });
    // The item's name is its text; the icon beside it is hidden from the name
    expect(item("a").querySelector(".mtrl-menu__item-trailing-icon")?.getAttribute("aria-hidden")).toBe("true");
    // An item with no text keeps the icon readable, so the svg can name it
    expect(item("b").querySelector(".mtrl-menu__item-trailing-icon")?.getAttribute("aria-hidden")).toBe(null);
  });

  test("is absent by default, and setItems adds and removes it in place", () => {
    menu = createMenu({ opener, items: [{ id: "a", text: "First", shortcut: "⌘A" }] });
    expect(item("a").querySelector(".mtrl-menu__item-trailing-icon")).toBe(null);

    menu.setItems([{ id: "a", text: "First", trailingIcon: TAG, shortcut: "⌘A" }]);
    expect(item("a").querySelector(".mtrl-menu__item-trailing-icon svg")).not.toBe(null);

    menu.setItems([{ id: "a", text: "First", trailingIcon: OTHER_TAG, shortcut: "⌘A" }]);
    expect(item("a").querySelector(".mtrl-menu__item-trailing-icon path")?.getAttribute("d")).toBe("M12 2l10 10-10 10L2 12z");

    menu.setItems([{ id: "a", text: "First", shortcut: "⌘A" }]);
    expect(item("a").querySelector(".mtrl-menu__item-trailing-icon")).toBe(null);
  });

  test("keeps the selection, the submenu arrow and the choice itself", () => {
    menu = createMenu({
      opener,
      items: [
        { id: "a", text: "Chosen", trailingIcon: TAG },
        { id: "more", text: "More", trailingIcon: TAG, hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] },
      ],
    });
    menu.setSelected("a");
    expect(item("a").classList.contains("mtrl-menu__item--selected")).toBe(true);
    expect(item("a").querySelector(".mtrl-menu__item-trailing-icon svg")).not.toBe(null);
    expect(item("more").classList.contains("mtrl-menu__item--submenu")).toBe(true);
    expect(item("more").getAttribute("aria-haspopup")).toBe("true");
  });

  test("an item with one stays a working choice", () => {
    const chosen: string[] = [];
    menu = createMenu({
      opener,
      items: [{ id: "a", text: "First", trailingIcon: TAG }],
      on: { select: (event) => chosen.push(event.itemId) },
    });
    item("a").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    expect(chosen).toEqual(["a"]);
  });
});
