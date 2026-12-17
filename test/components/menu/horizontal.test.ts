import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createMenu from "../../../src/components/menu";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  KeyboardEvent: dom.window.KeyboardEvent,
  CustomEvent: dom.window.CustomEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

describe("menu horizontal variant", () => {
  test("applies mtrl-menu--horizontal and marks icon-only items", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      variant: "horizontal",
      items: [
        { id: "cut", text: "Cut", icon: "<svg></svg>" },
        { id: "solo", text: "", icon: "<svg></svg>" },
      ],
    });
    expect(menu.element.classList.contains("mtrl-menu--horizontal")).toBe(true);
    expect(menu.element.classList.contains("mtrl-menu--vertical")).toBe(false);
    expect(menu.element.getAttribute("aria-orientation")).toBe("horizontal");
    const items = menu.element.querySelectorAll(".mtrl-menu__item");
    expect(items[0]?.classList.contains("mtrl-menu__item--icon-only")).toBe(false);
    expect(items[1]?.classList.contains("mtrl-menu__item--icon-only")).toBe(true);
    expect(items[1]?.querySelector(".mtrl-menu__item-text")).toBeNull();
    menu.destroy();
  });

  test("preserves supporting text on vertical icon-with-supporting items", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      items: [{ id: "s", text: "", icon: "<svg></svg>", supportingText: "Details" }],
    });
    const item = menu.element.querySelector(".mtrl-menu__item");
    expect(item?.classList.contains("mtrl-menu__item--icon-only")).toBe(false);
    expect(item?.querySelector(".mtrl-menu__item-supporting")?.textContent).toBe("Details");
    menu.destroy();
  });

  test("keeps child submenus vertical without mtrl-menu--horizontal", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      variant: "horizontal",
      items: [
        {
          id: "file",
          text: "File",
          hasSubmenu: true,
          submenu: [
            { id: "new", text: "New" },
            { id: "save", text: "Save" },
          ],
        },
      ],
    });
    menu.open();
    await new Promise((r) => setTimeout(r, 20));
    const fileItem = menu.element.querySelector<HTMLElement>("[data-id='file']");
    fileItem?.click();
    await new Promise((r) => setTimeout(r, 400));
    const submenu = document.body.querySelector<HTMLElement>(".mtrl-menu--submenu");
    expect(submenu).not.toBeNull();
    expect(submenu?.classList.contains("mtrl-menu--horizontal")).toBe(false);
    expect(submenu?.getAttribute("aria-orientation")).toBeNull();
    menu.destroy();
  });

  test("preserves supporting text on a vertical child item under a horizontal root", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      variant: "horizontal",
      items: [
        {
          id: "file",
          text: "File",
          hasSubmenu: true,
          submenu: [
            { id: "s", text: "", icon: "<svg></svg>", supportingText: "Details" },
          ],
        },
      ],
    });
    menu.open();
    await new Promise((r) => setTimeout(r, 20));
    menu.element.querySelector<HTMLElement>("[data-id='file']")?.click();
    await new Promise((r) => setTimeout(r, 400));

    const submenu = document.body.querySelector<HTMLElement>(".mtrl-menu--submenu");
    const childItem = submenu?.querySelector<HTMLElement>("[data-id='s']");
    expect(childItem?.classList.contains("mtrl-menu__item--icon-only")).toBe(false);
    expect(childItem?.querySelector(".mtrl-menu__item-supporting")?.textContent).toBe("Details");
    menu.destroy();
  });

  test("opens a vertical vibrant child submenu under a horizontal vibrant root", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      variant: "horizontal",
      color: "vibrant",
      items: [
        {
          id: "file",
          text: "File",
          hasSubmenu: true,
          submenu: [{ id: "save", text: "Save" }],
        },
      ],
    });
    menu.open();
    await new Promise((r) => setTimeout(r, 20));
    menu.element.querySelector<HTMLElement>("[data-id='file']")?.click();
    await new Promise((r) => setTimeout(r, 400));

    const submenu = document.body.querySelector<HTMLElement>(".mtrl-menu--submenu");
    expect(submenu?.classList.contains("mtrl-menu--horizontal")).toBe(false);
    expect(submenu?.classList.contains("mtrl-menu--vertical")).toBe(true);
    expect(submenu?.classList.contains("mtrl-menu--vibrant")).toBe(true);
    menu.destroy();
  });
});
