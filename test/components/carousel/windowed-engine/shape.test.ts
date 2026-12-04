// test/components/carousel/windowed-engine/shape.test.ts
//
// The motion object and the slide list are plain properties. Accessors kept
// each instance in dictionary mode.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../../dom-globals";
import { createCore } from "../../../../src/components/carousel/engine/core";
import { createSlides } from "../../../../src/components/carousel/engine/slides";
import type { CarouselConfig } from "../../../../src/components/carousel/types";

const NAMES = ["position", "destination", "moving", "releaseSpeed", "pressed", "tracking", "notched", "lone"] as const;

let dom: JSDOM;

// bun test runs every file in one process against one global object, so a
// window swapped here outlives this file: whatever runs next then holds a
// document from this jsdom and an HTMLElement from another realm, and
// `instanceof` quietly stops matching. Put every global back exactly as it
// was found -- an absent one deleted, a present one redefined -- after each
// test, even if close() throws.
const GLOBALS = ["window", "document", "HTMLElement", "Element", "Node", "Event", "CustomEvent"] as const;
let saved: ReturnType<typeof snapshotGlobals>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM("<!DOCTYPE html><div id=host></div>");
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
});
afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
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
