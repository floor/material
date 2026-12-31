import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createElementClass } from "../../src/elements/define";
import { loadingIndicatorElement, type LoadingIndicatorElement } from "../../src/elements/loading-indicator";
import { registerStyles } from "../../src/elements/styles";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

let tag: string;

const progressbar = (el: LoadingIndicatorElement): HTMLElement => {
  const bar = el.shadowRoot?.querySelector('[role="progressbar"]');
  if (!(bar instanceof dom.window.HTMLElement)) throw new Error("Expected inner progressbar");
  return bar;
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  // JSDOM has no 2D canvas context; the indicator still renders its accessible markup.
  dom.window.HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof dom.window.HTMLCanvasElement.prototype.getContext;
  registerStyles({ "loading-indicator": "" });
  tag = "test-loading-indicator";
  dom.window.customElements.define(tag, createElementClass(loadingIndicatorElement.spec));
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
  dom.window.close();
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

describe("<m-loading-indicator> aria-label (#2415)", () => {
  test("creation with an empty or absent aria-label names the progressbar Loading", () => {
    const empty = document.createElement(tag) as LoadingIndicatorElement;
    empty.setAttribute("aria-label", "");
    document.body.append(empty);
    expect(progressbar(empty).getAttribute("aria-label")).toBe("Loading");

    const plain = document.createElement(tag) as LoadingIndicatorElement;
    document.body.append(plain);
    expect(progressbar(plain).getAttribute("aria-label")).toBe("Loading");
  });

  test("a live empty aria-label falls back to Loading like creation does", () => {
    const host = document.createElement(tag) as LoadingIndicatorElement;
    host.setAttribute("aria-label", "Saving");
    document.body.append(host);
    const bar = progressbar(host);
    expect(bar.getAttribute("aria-label")).toBe("Saving");

    host.setAttribute("aria-label", "");
    expect(bar.getAttribute("aria-label")).toBe("Loading");
    expect(progressbar(host)).toBe(bar);
  });

  test("a named live update and removing the attribute keep the progressbar named", () => {
    const host = document.createElement(tag) as LoadingIndicatorElement;
    document.body.append(host);
    const bar = progressbar(host);
    expect(bar.getAttribute("aria-label")).toBe("Loading");

    host.setAttribute("aria-label", "Exporting");
    expect(bar.getAttribute("aria-label")).toBe("Exporting");
    host.removeAttribute("aria-label");
    expect(bar.getAttribute("aria-label")).toBe("Loading");
    host.setAttribute("aria-label", "Indexing");
    expect(bar.getAttribute("aria-label")).toBe("Indexing");
    expect(progressbar(host)).toBe(bar);
  });
});
