// test/ssr/carousel-engine.fixture.ts
//
// The engine is the browser's. A server writes the host and its declarations,
// as it does without an engine, and runs none of it.
import { expect, test } from "bun:test";
import "./css.fixture";
import { renderElement } from "../../src/ssr";
import { carouselElement } from "../../src/elements/carousel";
import { registerCarouselEngine, windowedEngine } from "../../src/components/carousel/windowed-engine";

const children = '<m-carousel-item src="a.jpg" label="Alpha"></m-carousel-item><m-carousel-item src="b.jpg" label="Beta"></m-carousel-item>';

test("the engine's entry is imported where there is no document", () => {
  expect(typeof document).toBe("undefined");
  expect(typeof windowedEngine).toBe("function");
});

test("a server's output is the same with an engine, registered or not, but for the attribute", () => {
  const plain = renderElement("m-carousel", { variant: "hero", index: 1 }, children);
  expect(plain).toBe(`<m-carousel index="1" variant="hero">${children}</m-carousel>`);
  const named = (): string => renderElement("m-carousel", { variant: "hero", index: 1, engine: "windowed" }, children);
  const without = named().replace(' engine="windowed"', "");
  expect(without).toBe(plain);
  let ran = 0;
  registerCarouselEngine("windowed", () => { ran++; throw new Error("the engine ran on the server"); });
  expect(named().replace(' engine="windowed"', "")).toBe(plain);
  expect(ran).toBe(0);
  expect(carouselElement.spec.ssr).toBe(false);
});

test("no name is warned about on the server", () => {
  const warn = console.warn;
  const warnings: unknown[] = [];
  console.warn = (...args: unknown[]) => void warnings.push(args);
  try { renderElement("m-carousel", { engine: "no-such-engine" }, children); } finally { console.warn = warn; }
  expect(warnings).toEqual([]);
});
