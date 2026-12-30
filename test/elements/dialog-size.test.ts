import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createElementClass } from "../../src/elements/define";
import { dialogElement } from "../../src/elements/dialog";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

beforeAll(() => {
  restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, SVGElement: w.SVGElement, Element: w.Element, Node: w.Node, Event: w.Event,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.customElements.define("test-dialog-size", createElementClass(dialogElement.spec));
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const mount = (attributes: Record<string, string> = {}, icon = false): HTMLElement => {
  const host = w.document.createElement("test-dialog-size");
  host.setAttribute("headline", "Confirm");
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  if (icon) {
    const element = w.document.createElement("span");
    element.slot = "icon";
    element.textContent = "!";
    host.append(element);
  }
  w.document.body.append(host);
  return host;
};

const dialog = (host: HTMLElement): HTMLElement => host.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog")!;
const classes = (host: HTMLElement): string[] => Array.from(dialog(host).classList).sort();

test("size changes in place and matches a dialog created with that size", () => {
  const host = mount();
  const node = dialog(host);
  for (const size of ["small", "medium", "large"]) {
    host.setAttribute("size", size);
    expect(dialog(host)).toBe(node);
    expect(classes(host)).toEqual(classes(mount({ size })));
  }
  host.removeAttribute("size");
  expect(dialog(host)).toBe(node);
  expect(classes(host)).toEqual(classes(mount()));
});

test("a size change keeps the layout of the slotted icon", async () => {
  const host = mount({}, true);
  await Promise.resolve();
  const node = dialog(host);
  expect(node.classList.contains("mtrl-dialog--with-icon")).toBe(true);
  host.setAttribute("size", "large");
  expect(dialog(host)).toBe(node);
  expect(node.classList.contains("mtrl-dialog--with-icon")).toBe(true);
});

test("a change to or from full screen gives the dialog a full-screen one has", () => {
  const host = mount({ size: "small" });
  const shape = (el: HTMLElement) => ({
    classes: classes(el),
    role: dialog(el).getAttribute("role"),
    close: !!dialog(el).querySelector(".mtrl-dialog__header-close"),
    icon: !!dialog(el).querySelector(".mtrl-dialog__icon"),
  });
  host.setAttribute("size", "fullscreen");
  expect(shape(host)).toEqual(shape(mount({ size: "fullscreen" })));
  host.setAttribute("size", "large");
  expect(shape(host)).toEqual(shape(mount({ size: "large" })));
});

test("size does not change a dialog with the fullscreen attribute", () => {
  const host = mount({ fullscreen: "" });
  const node = dialog(host);
  host.setAttribute("size", "large");
  expect(dialog(host)).toBe(node);
  expect(classes(host)).toEqual(classes(mount({ fullscreen: "" })));
});
