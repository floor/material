import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createElementClass } from "../../src/elements/define";
import { loadingIndicatorElement } from "../../src/elements/loading-indicator";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const pendingFrames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (callback: FrameRequestCallback) => {
    const id = ++nextFrame;
    pendingFrames.set(id, callback);
    return id;
  },
  cancelAnimationFrame: (id: number) => {
    pendingFrames.delete(id);
  },
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // Pixel rendering is tested separately. JSDOM needs no native canvas to
  // verify the element's ARIA, sizing and animation lifecycle.
  dom.window.HTMLCanvasElement.prototype.getContext = () => null;
  dom.window.customElements.define(
    "m-loading-indicator",
    createElementClass(loadingIndicatorElement.spec),
  );
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
  pendingFrames.clear();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const create = (attributes: Record<string, string> = {}) => {
  const host = document.createElement("m-loading-indicator");
  for (const [key, value] of Object.entries(attributes)) host.setAttribute(key, value);
  document.body.append(host);
  return host;
};
const indicator = (host: HTMLElement) =>
  host.shadowRoot!.querySelector<HTMLElement>(".mtrl-loading-indicator")!;
const canvas = (host: HTMLElement) => host.shadowRoot!.querySelector("canvas")!;

test("exposes a named, indeterminate progressbar by default", () => {
  const host = create();
  const bar = indicator(host);
  expect(bar.getAttribute("role")).toBe("progressbar");
  expect(bar.getAttribute("aria-label")).toBe("Loading");
  expect(bar.hasAttribute("aria-valuenow")).toBe(false);
  expect(canvas(host).getAttribute("aria-hidden")).toBe("true");
  expect(canvas(host).style.width).toBe("48px");
});

test("reads, updates and restores the size on the connected element", () => {
  const host = create({ size: "64" });
  const originalCanvas = canvas(host);
  expect(originalCanvas.style.width).toBe("64px");

  host.setAttribute("size", "80");
  expect(canvas(host)).toBe(originalCanvas);
  expect(originalCanvas.style.width).toBe("80px");
  expect(originalCanvas.style.height).toBe("80px");
  host.removeAttribute("size");
  expect(originalCanvas.style.width).toBe("48px");
  expect(originalCanvas.style.height).toBe("48px");
});

test("applies the contained variant on connection and when toggled", () => {
  const host = create({ contained: "" });
  const contained = () =>
    indicator(host).classList.contains("mtrl-loading-indicator--contained");
  expect(contained()).toBe(true);

  host.removeAttribute("contained");
  expect(contained()).toBe(false);
  host.setAttribute("contained", "");
  expect(contained()).toBe(true);
});

test("updates determinate value and returns to indeterminate on removal", () => {
  const host = create({ value: "0.25" });
  const bar = indicator(host);
  expect(bar.getAttribute("aria-valuemin")).toBe("0");
  expect(bar.getAttribute("aria-valuemax")).toBe("100");
  expect(bar.getAttribute("aria-valuenow")).toBe("25");

  host.setAttribute("value", "0");
  expect(bar.getAttribute("aria-valuenow")).toBe("0");
  host.setAttribute("value", "0.75");
  expect(bar.getAttribute("aria-valuenow")).toBe("75");
  host.removeAttribute("value");
  expect(indicator(host)).toBe(bar);
  expect(bar.hasAttribute("aria-valuenow")).toBe(false);
  expect(bar.hasAttribute("aria-valuemin")).toBe(false);
  expect(bar.hasAttribute("aria-valuemax")).toBe(false);
});

test("updates the accessible label and restores its default on removal", () => {
  const host = create({ "aria-label": "Loading files" });
  const bar = indicator(host);
  expect(bar.getAttribute("aria-label")).toBe("Loading files");

  host.setAttribute("aria-label", "Loading messages");
  expect(bar.getAttribute("aria-label")).toBe("Loading messages");
  host.removeAttribute("aria-label");
  expect(indicator(host)).toBe(bar);
  expect(bar.getAttribute("aria-label")).toBe("Loading");
});

test("treats an empty aria-label as absent at creation and when cleared live", () => {
  const empty = create({ "aria-label": "" });
  expect(indicator(empty).getAttribute("aria-label")).toBe("Loading");

  const host = create({ "aria-label": "Saving" });
  const bar = indicator(host);
  expect(bar.getAttribute("aria-label")).toBe("Saving");

  host.setAttribute("aria-label", "");
  expect(indicator(host)).toBe(bar);
  expect(bar.getAttribute("aria-label")).toBe("Loading");
});

test("start and stop control one animation loop and disconnect cancels it", async () => {
  const host = create();
  expect(pendingFrames.size).toBe(1);

  host.stop();
  expect(pendingFrames.size).toBe(0);
  host.stop();
  expect(pendingFrames.size).toBe(0);

  host.start();
  expect(pendingFrames.size).toBe(1);
  host.start();
  expect(pendingFrames.size).toBe(1);
  const [id, callback] = pendingFrames.entries().next().value!;
  pendingFrames.delete(id);
  callback(performance.now());
  expect(pendingFrames.size).toBe(1);

  host.remove();
  await Promise.resolve();
  expect(pendingFrames.size).toBe(0);
});
