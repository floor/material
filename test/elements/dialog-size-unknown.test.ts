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
  w.customElements.define("test-dialog-size-unknown", createElementClass(dialogElement.spec));
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const mount = (size?: string): HTMLElement => {
  const host = w.document.createElement("test-dialog-size-unknown");
  host.setAttribute("headline", "Confirm");
  if (size !== undefined) host.setAttribute("size", size);
  w.document.body.append(host);
  return host;
};

const dialog = (host: HTMLElement): HTMLElement => host.shadowRoot!.querySelector<HTMLElement>(".mtrl-dialog")!;

test("replacing or removing an unknown initial size leaves no stale modifier class", () => {
  const toSmall = mount("bogus");
  toSmall.setAttribute("size", "small");
  expect(dialog(toSmall).classList.contains("mtrl-dialog--bogus")).toBe(false);
  expect(dialog(toSmall).classList.contains("mtrl-dialog--small")).toBe(true);

  const removed = mount("bogus");
  removed.removeAttribute("size");
  expect(dialog(removed).classList.contains("mtrl-dialog--bogus")).toBe(false);
});

test("replacing an unknown live size leaves no stale modifier class", () => {
  const host = mount("small");
  host.setAttribute("size", "bogus");
  host.setAttribute("size", "large");
  expect(dialog(host).classList.contains("mtrl-dialog--bogus")).toBe(false);
  expect(dialog(host).classList.contains("mtrl-dialog--large")).toBe(true);
});
