import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const { window } = dom;
const values = {
  window,
  document: window.document,
  navigator: window.navigator,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  Event: window.Event,
  KeyboardEvent: window.KeyboardEvent,
  MouseEvent: window.MouseEvent,
  FocusEvent: window.FocusEvent,
  CustomEvent: window.CustomEvent,
  MutationObserver: window.MutationObserver,
  customElements: window.customElements,
  getComputedStyle: window.getComputedStyle.bind(window),
  HTMLButtonElement: window.HTMLButtonElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLDivElement: window.HTMLDivElement,
  DocumentFragment: window.DocumentFragment,
  DOMParser: window.DOMParser,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  CSSStyleSheet: window.CSSStyleSheet,
  ShadowRoot: window.ShadowRoot,
  HTMLSlotElement: window.HTMLSlotElement,
};
for (const [name, value] of Object.entries(values)) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const bundle = process.argv[2];
if (!bundle) throw new Error("missing shape bundle");
const { countShapes } = await import(bundle);
console.log(JSON.stringify(countShapes()));
