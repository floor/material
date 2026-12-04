// test/components/carousel/windowed-engine/shape.test.ts
//
// The motion object and the slide list are plain properties. Accessors kept
// each instance in dictionary mode.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { createCore } from "../../../../src/components/carousel/engine/core";
import { createSlides } from "../../../../src/components/carousel/engine/slides";
import type { CarouselConfig } from "../../../../src/components/carousel/types";

const NAMES = ["position", "destination", "moving", "releaseSpeed", "pressed", "tracking", "notched", "lone"] as const;

let dom: JSDOM;
const host = globalThis as { window?: unknown; document?: unknown };
let previousWindow: unknown;
let previousDocument: unknown;
beforeEach(() => {
  previousWindow = host.window;
  previousDocument = host.document;
  dom = new JSDOM("<!DOCTYPE html><div id=host></div>");
  host.window = dom.window;
  host.document = dom.window.document;
});
afterEach(() => {
  dom.window.close();
  host.window = previousWindow;
  host.document = previousDocument;
});

test("the motion state is read through methods", () => {
  const object = createCore({ bounds: () => null, reducedMotion: () => false, connected: () => true, onFrame: () => {}, onRest: () => {} });
  for (const name of NAMES) {
    const descriptor = Object.getOwnPropertyDescriptor(object, name);
    expect(descriptor?.get).toBeUndefined();
    expect(typeof descriptor?.value).toBe("function");
  }
  expect(object.position()).toBe(0);
  expect(object.moving()).toBe(false);
  expect(object.releaseSpeed()).toBeNull();
});

test("the slide records are the array assigned for the collection", () => {
  const host = dom.window.document.querySelector("#host") as HTMLElement;
  const config = { prefix: "mtrl", slides: [{ title: "S1" }, { title: "S2" }, { title: "S3" }] } as CarouselConfig;
  const slides = createSlides({ element: host, getClass: () => "mtrl-carousel" }, { config, vertical: false, corner: "0", onChange: () => {} });
  const descriptor = Object.getOwnPropertyDescriptor(slides, "records");
  expect(descriptor?.get).toBeUndefined();
  expect(Array.isArray(descriptor?.value)).toBe(true);
  expect(descriptor?.value).toHaveLength(3);
  expect(slides.records).toBe(descriptor?.value);
});
