// test/ssr/carousel-engine.fixture.ts
//
// The compatibility engine name does not change the server preview.
import { expect, test } from "bun:test";
import "./css.fixture";
import { renderElement } from "../../src/ssr";
import { parseHTML } from "linkedom";
import { carouselElement } from "../../src/elements/carousel";
import { createElementClass } from "../../src/elements/define";
import { disposeElement } from "../../src/elements/lifecycle";
import { withServerScope } from "../../src/ssr/server-dom";
import { registerCarouselEngine, windowedEngine } from "../../src/components/carousel/windowed-engine";

const children = '<m-carousel-item src="a.jpg" label="Alpha"></m-carousel-item><m-carousel-item src="b.jpg" label="Beta"></m-carousel-item>';

test("the engine's entry is imported where there is no document", () => {
  expect(typeof document).toBe("undefined");
  expect(typeof windowedEngine).toBe("function");
});

test("a server's output is the same with an engine, registered or not, but for the attribute", () => {
  const plain = renderElement("m-carousel", { variant: "hero", index: 1 }, children);
  expect(plain).toContain('shadowrootmode="open"');
  expect(plain).toContain('aria-label="Beta, 2 of 2"');
  expect(plain).toEndWith(`${children}</m-carousel>`);
  const named = (): string => renderElement("m-carousel", { variant: "hero", index: 1, engine: "windowed" }, children);
  const without = named().replace(' engine="windowed"', "");
  expect(without).toBe(plain);
  let ran = 0;
  registerCarouselEngine("windowed", () => { ran++; throw new Error("the engine ran on the server"); });
  expect(named().replace(' engine="windowed"', "")).toBe(plain);
  expect(ran).toBe(0);
});

test("no name is warned about on the server", () => {
  const warn = console.warn;
  const warnings: unknown[] = [];
  console.warn = (...args: unknown[]) => void warnings.push(args);
  try { renderElement("m-carousel", { engine: "no-such-engine" }, children); } finally { console.warn = warn; }
  expect(warnings).toEqual([]);
});


test("the server window is bounded and includes the initial slide", () => {
  const items = Array.from({ length: 60 }, (_, i) => `<m-carousel-item label="Slide ${i}"></m-carousel-item>`).join("");
  const html = renderElement("m-carousel", {
    variant: "uncontained", index: 30, "item-width": 30, style: "width:900px;height:200px",
  }, items);
  const template = parseHTML(html).document.querySelector("template")!;
  const slides = Array.from(template.content.querySelectorAll('[part="layer"] > [part="item"]'));
  expect(slides).toHaveLength(18);
  expect(new Set(slides.map(slide => slide.getAttribute("data-index"))).size).toBe(slides.length);
  expect(slides.find(slide => slide.getAttribute("data-index") === "30")?.getAttribute("aria-label")).toBe("Slide 30, 31 of 60");
});


test("the reduced-motion preview resets the mask variables the inline styles carry", () => {
  const items = Array.from({ length: 6 }, (_, i) => `<m-carousel-item src="${i}.jpg" label="Slide ${i + 1}"></m-carousel-item>`).join("");
  const html = renderElement("m-carousel", { variant: "multi-browse", style: "width:682px;height:240px" }, items);
  const template = parseHTML(html).document.querySelector("template")!;
  const style = template.content.querySelector("style[data-mtrl-carousel-preview]")!;
  const media = (style.textContent ?? "").slice((style.textContent ?? "").indexOf("@media (prefers-reduced-motion: reduce)"));
  const inline = template.content.querySelector('[part="item"]')?.getAttribute("style") ?? "";
  // Ordinary motion writes the mask variables inline on each slide…
  expect(inline).toContain("--mtrl-carousel-mask-inset");
  expect(inline).toContain("--mtrl-carousel-mask-offset");
  // …so reduced motion must carry the placement's real inset (0px would size
  // the image to the narrow box instead of the full item) and shift the image
  // with a logical margin, which also covers direction:rtl inherited from CSS.
  expect(media).toMatch(/--mtrl-carousel-mask-inset:[1-9][0-9.]*px!important/);
  expect(media).toContain('margin-inline-start:calc(-1 * var(--mtrl-carousel-mask-inset, 0px))!important');
});


test("the carousel preview starts no browser work", () => {
  withServerScope(scope => {
    customElements.define("m-carousel", createElementClass(carouselElement.spec));
    const host = scope.document.createElement("m-carousel");
    host.setAttribute("style", "width:600px;height:200px");
    host.innerHTML = children;
    scope.mount(host);
    expect(host.shadowRoot?.querySelectorAll('[part="layer"] > [part="item"]')).toHaveLength(2);
    expect(scope.resources.snapshot()).toEqual({ tasks: 0, observers: 0, listeners: 0 });
    disposeElement(host);
    expect(scope.resources.snapshot()).toEqual({ tasks: 0, observers: 0, listeners: 0 });
  });
});
