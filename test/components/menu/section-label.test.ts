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

describe("menu section-label", () => {
  test("renders .mtrl-menu__section-label with role=presentation and leaves item navigation intact", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      items: [
        { type: "section-label", text: "Actions" },
        { id: "cut", text: "Cut" },
      ],
    });
    const label = menu.element.querySelector(".mtrl-menu__section-label");
    expect(label?.textContent).toBe("Actions");
    expect(label?.getAttribute("role")).toBe("presentation");
    expect(menu.element.querySelectorAll(".mtrl-menu__item")).toHaveLength(1);
    menu.destroy();
  });

  test("renders nested section-label in submenu as presentation and focuses first command", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const selected: string[] = [];
    const menu = createMenu({
      opener,
      items: [
        {
          id: "file",
          text: "File",
          hasSubmenu: true,
          submenu: [
            { type: "section-label", text: "Actions" } as never,
            { id: "save", text: "Save" },
          ],
        },
      ],
    });
    menu.on("select", (e) => selected.push(e.itemId));
    menu.open();
    await new Promise((r) => setTimeout(r, 20));
    const fileItem = menu.element.querySelector<HTMLElement>("[data-id='file']");
    fileItem?.focus();
    fileItem?.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));

    const submenu = document.body.querySelector<HTMLElement>(".mtrl-menu--submenu");
    expect(submenu).not.toBeNull();
    const label = submenu?.querySelector<HTMLElement>(".mtrl-menu__section-label");
    expect(label?.textContent).toBe("Actions");
    expect(label?.getAttribute("role")).toBe("presentation");
    expect(submenu?.querySelectorAll(".mtrl-menu__item")).toHaveLength(1);
    expect(document.activeElement?.getAttribute("data-id")).toBe("save");

    label?.click();
    expect(selected).toEqual([]);
    const saveItem = submenu?.querySelector<HTMLElement>("[data-id='save']");
    saveItem?.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(selected).toEqual(["save"]);
    menu.destroy();
  });
});
