import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createDeclarationClass, createElementClass } from "../../src/elements/define";
import { carouselElement, carouselItemDeclaration } from "../../src/elements/carousel";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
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
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", { get: () => 360, configurable: true });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", { get: () => 200, configurable: true });
  dom.window.customElements.define("test-carousel-outlined-item", createDeclarationClass(carouselItemDeclaration.attributes));
  dom.window.customElements.define("test-carousel-outlined", createElementClass(carouselElement.spec));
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

test("m-carousel-item[outlined] applies .mtrl-carousel__item--outlined", async () => {
  const host = document.createElement("test-carousel-outlined");
  const a = document.createElement("test-carousel-outlined-item");
  a.setAttribute("outlined", "");
  a.setAttribute("label", "Outlined");
  const b = document.createElement("test-carousel-outlined-item");
  b.setAttribute("label", "Plain");
  host.append(a, b);
  document.body.append(host);
  await Promise.resolve();

  const items = host.shadowRoot!.querySelectorAll(".mtrl-carousel__item");
  expect(items[0]?.classList.contains("mtrl-carousel__item--outlined")).toBe(true);
  expect(items[1]?.classList.contains("mtrl-carousel__item--outlined")).toBe(false);
});
