import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createElementClass } from "../../src/elements/define";
import { sliderElement } from "../../src/elements/slider";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

beforeAll(() => {
  restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, Event: w.Event,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.customElements.define("test-slider-aria", createElementClass(sliderElement.spec));
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const mount = (attributes: Record<string, string>): HTMLElement => {
  const host = w.document.createElement("test-slider-aria");
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  w.document.body.append(host);
  return host;
};

const names = (host: HTMLElement): (string | null)[] =>
  Array.from(host.shadowRoot!.querySelectorAll('[role="slider"]'), (handle) => handle.getAttribute("aria-label"));

test("an empty aria-label at creation falls back to the visible label", () => {
  expect(names(mount({ label: "Volume", "aria-label": "" }))).toEqual(["Volume"]);
  expect(names(mount({ label: "Price", "aria-label": "", range: "" }))).toEqual(["Price minimum", "Price maximum"]);
});

test("an aria-label emptied later falls back to the visible label", () => {
  const single = mount({ label: "Volume", "aria-label": "Music volume" });
  expect(names(single)).toEqual(["Music volume"]);
  single.setAttribute("aria-label", "");
  expect(names(single)).toEqual(["Volume"]);

  const range = mount({ label: "Price", "aria-label": "Budget", range: "" });
  expect(names(range)).toEqual(["Budget minimum", "Budget maximum"]);
  range.setAttribute("aria-label", "");
  expect(names(range)).toEqual(["Price minimum", "Price maximum"]);
});

test("without a visible label an empty aria-label leaves the handles unnamed", () => {
  expect(names(mount({ "aria-label": "" }))).toEqual([null]);
});
