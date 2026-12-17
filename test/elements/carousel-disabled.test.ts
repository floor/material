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
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", { configurable: true, value: 360 });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", { configurable: true, value: 200 });
  dom.window.customElements.define("test-carousel-disabled-item", createDeclarationClass(carouselItemDeclaration.attributes));
  dom.window.customElements.define("test-carousel-disabled", createElementClass(carouselElement.spec));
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

test("m-carousel-item[disabled] applies aria-disabled=true and .mtrl-carousel__item--disabled", async () => {
  const host = document.createElement("test-carousel-disabled");
  const item = document.createElement("test-carousel-disabled-item");
  item.setAttribute("disabled", "");
  item.textContent = "Disabled slide";
  host.append(item);
  document.body.append(host);
  await Promise.resolve();

  const slide = host.shadowRoot?.querySelector(".mtrl-carousel__item");
  expect(slide?.getAttribute("aria-disabled")).toBe("true");
  expect(slide?.classList.contains("mtrl-carousel__item--disabled")).toBe(true);
});
