// Regression for #2489: an empty or whitespace-only aria-label must not drop
// the aria-labelledby fallback to the headline (or the title fallback).
// Exercises the shared syncSheet used by <m-side-sheet> and <m-bottom-sheet>.
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { JSDOM } from "jsdom";
import { syncSheet, type SheetParts } from "../../src/elements/sheet";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const previous = new Map<string, PropertyDescriptor | undefined>();
beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
  })) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
});
afterAll(() => {
  for (const [key, d] of previous) {
    if (d) Object.defineProperty(globalThis, key, d);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const PARTS: SheetParts = {
  container: "side-sheet__container",
  header: "side-sheet__header",
  title: "side-sheet__title",
} as SheetParts;

// A real DOM surface mirroring what the component renders: a container, a
// header and a title whose headline slot carries the fallback text.
const build = (headline: string, surfaceTag = "div") => {
  const element = document.createElement(surfaceTag);
  const container = document.createElement("div");
  container.className = "mtrl-side-sheet__container";
  const header = document.createElement("div");
  header.className = "mtrl-side-sheet__header";
  const title = document.createElement("div");
  title.className = "mtrl-side-sheet__title";
  title.id = "headline-id";
  const slot = document.createElement("slot");
  slot.textContent = headline;
  title.append(slot);
  header.append(title);
  container.append(header);
  element.append(container);
  const component = { element, getClass: (n: string) => `mtrl-${n}` } as any;
  const host = document.createElement("m-side-sheet");
  return { host, component, container, element };
};

const run = (host: HTMLElement, component: any) => syncSheet(host, component, PARTS);

describe("syncSheet naming with an empty aria-label (#2489)", () => {
  test("empty aria-label keeps the headline via aria-labelledby", () => {
    const { host, component, container } = build("Filters");
    host.setAttribute("aria-label", "");
    run(host, component);
    expect(container.getAttribute("aria-labelledby")).toBe("headline-id");
    expect(container.getAttribute("aria-label")).toBeNull();
  });

  test("whitespace-only aria-label keeps the headline", () => {
    const { host, component, container } = build("Filters");
    host.setAttribute("aria-label", "   ");
    run(host, component);
    expect(container.getAttribute("aria-labelledby")).toBe("headline-id");
    expect(container.getAttribute("aria-label")).toBeNull();
  });

  test("a real aria-label still names the surface directly", () => {
    const { host, component, container } = build("Filters");
    host.setAttribute("aria-label", "Custom name");
    run(host, component);
    expect(container.getAttribute("aria-label")).toBe("Custom name");
    expect(container.getAttribute("aria-labelledby")).toBeNull();
  });

  test("no headline: empty aria-label falls back to a non-empty title", () => {
    const { host, component, container } = build("");
    host.setAttribute("title", "From title");
    host.setAttribute("aria-label", "");
    run(host, component);
    expect(container.getAttribute("aria-label")).toBe("From title");
  });

  test("no headline: empty title does not write an empty aria-label", () => {
    const { host, component, container } = build("");
    host.setAttribute("title", "");
    host.setAttribute("aria-label", "");
    run(host, component);
    expect(container.getAttribute("aria-label")).toBeNull();
    expect(container.getAttribute("aria-labelledby")).toBeNull();
  });

  test("dialog-like surface: empty aria-label keeps the headline", () => {
    const { host, component, element } = build("Filters", "dialog");
    host.setAttribute("aria-label", "");
    run(host, component);
    expect(element.getAttribute("aria-labelledby")).toBe("headline-id");
    expect(element.getAttribute("aria-label")).toBeNull();
  });
});