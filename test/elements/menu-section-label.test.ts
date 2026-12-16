import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { menuElement, menuItemDeclaration } from "../../src/elements/menu";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  KeyboardEvent: dom.window.KeyboardEvent,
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
  dom.window.customElements.define("test-menu-section-item", createDeclarationClass(menuItemDeclaration.attributes));
  dom.window.customElements.define("test-menu-section", createElementClass(menuElement.spec));
});

afterEach(async () => {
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

test("m-menu-item[section-label] renders .mtrl-menu__section-label", async () => {
  const host = document.createElement("test-menu-section");
  const section = document.createElement("test-menu-section-item");
  section.setAttribute("section-label", "");
  section.textContent = "Actions";
  const item = document.createElement("test-menu-section-item");
  item.setAttribute("value", "cut");
  item.textContent = "Cut";
  host.append(section, item);
  document.body.append(host);
  await Promise.resolve();

  const root = host.shadowRoot!;
  expect(root.querySelector(".mtrl-menu__section-label")?.textContent).toBe("Actions");
  expect(root.querySelectorAll(".mtrl-menu__item")).toHaveLength(1);
});

test("nested m-menu-item[section-label] in submenu renders as presentation", async () => {
  const opener = document.createElement("button");
  opener.id = "nested-opener";
  document.body.append(opener);
  const host = document.createElement("test-menu-section");
  host.setAttribute("anchor", "nested-opener");
  const file = document.createElement("test-menu-section-item");
  file.setAttribute("label", "File");
  file.setAttribute("value", "file");
  const section = document.createElement("test-menu-section-item");
  section.setAttribute("section-label", "");
  section.textContent = "Actions";
  const save = document.createElement("test-menu-section-item");
  save.setAttribute("value", "save");
  save.textContent = "Save";
  file.append(section, save);
  host.append(file);
  document.body.append(host);
  await Promise.resolve();

  (host as unknown as { show: () => void }).show();
  await new Promise((r) => setTimeout(r, 20));
  const fileEl = host.shadowRoot?.querySelector<HTMLElement>("[data-id='file']");
  fileEl?.click();
  await new Promise((r) => setTimeout(r, 400));

  const submenu = document.body.querySelector<HTMLElement>(".mtrl-menu--submenu");
  expect(submenu).not.toBeNull();
  const label = submenu?.querySelector<HTMLElement>(".mtrl-menu__section-label");
  expect(label?.textContent).toBe("Actions");
  expect(label?.getAttribute("role")).toBe("presentation");
  expect(submenu?.querySelectorAll(".mtrl-menu__item")).toHaveLength(1);
});
