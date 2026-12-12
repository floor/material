// test/components/carousel/engine-only.test.ts
//
// The carousel moves its slides itself, with or without next.8's opt-in: the
// `engine` option, the subpath's `windowedEngine` and `registerCarouselEngine`,
// and the element's `engine` attribute are accepted and change nothing.
import { describe, test, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../dom-globals";

let dom: JSDOM;
let frames: FrameRequestCallback[];
// bun test shares one global object across files: put the swapped realm and
// the observer shim back exactly as found, even if close() throws.
const GLOBALS = ["window", "document", "HTMLElement", "Element", "Node", "Event",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver", "ResizeObserver"] as const;
let saved: ReturnType<typeof snapshotGlobals>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  const g = globalThis as any;
  g.window = dom.window;
  g.document = dom.window.document;
  for (const name of ["HTMLElement", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver"]) g[name] = (dom.window as any)[name];
  g.ResizeObserver = class { observe() {} disconnect() {} };
  frames = [];
  (dom.window as any).requestAnimationFrame = (frame: FrameRequestCallback) => frames.push(frame);
  (dom.window as any).cancelAnimationFrame = () => {};
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", { get: () => 360, configurable: true });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", { get: () => 200, configurable: true });
});
afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

import { createCarousel, type CarouselConfig } from "../../../src/components/carousel";
import { registerCarouselEngine, windowedEngine } from "../../../src/components/carousel/windowed-engine";
import { carouselElement } from "../../../src/elements/carousel";

const slides = (count: number) => Array.from({ length: count }, (_, i) => ({ title: `Slide ${i + 1}` }));
const mount = (options: CarouselConfig = {}) => {
  const carousel = createCarousel({ slides: slides(40), ...options });
  document.body.append(carousel.element);
  return carousel;
};
/** What the page holds of a carousel: the slides in it and where they are */
const held = (carousel: { element: HTMLElement; slides: { getElements: () => HTMLElement[] } }) => ({
  slides: carousel.slides.getElements().map((el) => `${el.dataset.index} ${el.style.transform}`),
  scroller: (carousel.element.querySelector(".mtrl-carousel__scroller") as HTMLElement).style.overflowX,
  snaps: carousel.element.querySelectorAll(".mtrl-carousel__snap").length,
});

describe("the carousel moves its slides itself", () => {
  test("without an engine, only the slides near the position are in the page, and the browser scrolls nothing", () => {
    const carousel = mount();
    const now = held(carousel);
    expect(now.slides.length).toBeGreaterThan(0);
    expect(now.slides.length).toBeLessThan(40);
    expect([now.scroller, now.snaps]).toEqual(["clip", 0]);
  });

  test("next.8's engine option is accepted and changes nothing, with the subpath's engine or any other", () => {
    const plain = held(mount());
    expect(held(mount({ engine: windowedEngine }))).toEqual(plain);
    let ran = 0;
    const other: CarouselConfig["engine"] = () => () => { ran++; throw new Error("an engine of the page's ran"); };
    expect(held(mount({ engine: other }))).toEqual(plain);
    expect(ran).toBe(0);
  });

  test("registerCarouselEngine is accepted and its engine never runs", () => {
    let ran = 0;
    expect(() => registerCarouselEngine("windowed", () => () => { ran++; throw new Error("ran"); })).not.toThrow();
    const element = carouselElement.spec.create({ engine: "windowed", slides: [] } as never) as unknown as { element: HTMLElement };
    document.body.append(element.element);
    expect(ran).toBe(0);
  });

  test("the element's engine attribute, native or any name, gives the same carousel, and says nothing", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const declared = slides(40).map((slide, i) => ({ value: String(i), slide }));
      const build = (engine?: string) => {
        const component = carouselElement.spec.create({ ...(engine ? { engine } : {}), slides: declared } as never) as unknown as { element: HTMLElement; slides: { getElements: () => HTMLElement[] } };
        document.body.append(component.element);
        return held(component);
      };
      const plain = build();
      expect(plain.slides.length).toBeLessThan(40);
      for (const name of ["native", "windowed", "no-such"]) expect([name, build(name)]).toEqual([name, plain]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
