// A preview anchor that differs from the first live start must survive a later
// draw that lands on it. Clearing the anchor after the style is cached leaves
// the old left in place and the transform no longer subtracts it.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { installGlobals } from "../../dom-globals";
import { createSlideElement } from "../../../src/components/carousel/features/slides";
import { createSlides } from "../../../src/components/carousel/engine/slides";
import type { Layout, Placement } from "../../../src/components/carousel/engine/geometry";

let restore: (() => void) | undefined;

beforeEach(() => {
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  restore = installGlobals({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  }, () => dom.window.close());
});

afterEach(() => restore?.());

const visual = (element: HTMLElement): number => {
  const left = Number.parseFloat(element.style.left);
  const shift = Number(/^translate3d\(([-\d.]+)px/.exec(element.style.transform)?.[1] ?? "0");
  return (Number.isFinite(left) ? left : 0) + shift;
};

describe("an adopted preview anchor", () => {
  test("a later draw that lands on the anchor does not add the inset twice", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const prefix = "mtrl-carousel";
    const adopted = createSlideElement(prefix, { title: "One" }, 0);
    adopted.dataset.index = "0";
    adopted.style.position = "absolute";
    adopted.style.left = "284px";
    const slides = createSlides(
      { element: host, getClass: (name) => `mtrl-${name}` },
      { config: { prefix: "mtrl", slides: [{ title: "One" }] }, vertical: false, corner: "0", onChange: () => {} },
      [adopted],
    );
    slides.anchor(false);
    expect(slides.records[0]?.origin).toBe(284);
    let start = 250;
    const layout = {
      itemSize: 200,
      stops: { bounds: [0, 1] },
      range: () => [0, 0],
      place: () => (_occurrence: number, out: Placement) => {
        out.start = start;
        out.inset = 0;
        out.fade = 1;
        out.offscreen = false;
      },
    } as unknown as Layout;
    const draw = () => slides.draw(layout, 0, 1, []);
    draw();
    expect(visual(adopted)).toBe(250);
    start = 283.5;
    draw();
    expect(visual(adopted)).toBe(283.5);
    start = 284;
    draw();
    expect(visual(adopted)).toBe(284);
  });
});
