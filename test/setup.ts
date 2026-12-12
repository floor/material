// test/setup.ts
import { installGlobals } from "./dom-globals";
import { JSDOM } from 'jsdom';

// Set up a basic DOM environment
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'http://localhost',
  contentType: 'text/html',
  includeNodeLocations: true,
  storageQuota: 10000000
});

// This shared preload provides the baseline DOM for the test process.
installGlobals({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  KeyboardEvent: dom.window.KeyboardEvent,
  MouseEvent: dom.window.MouseEvent,
  CustomEvent: dom.window.CustomEvent,
  DOMRect: dom.window.DOMRect,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLDivElement: dom.window.HTMLDivElement,
  Touch: dom.window.Touch,
  TouchEvent: dom.window.TouchEvent,
  DocumentFragment: dom.window.DocumentFragment,
  DOMParser: dom.window.DOMParser,
});
