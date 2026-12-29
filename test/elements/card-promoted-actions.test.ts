import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { cardElement } from "../../src/elements/card";
import { createElementClass } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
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
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-card-pa", createElementClass(cardElement.spec));
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const mount = (html: string, attributes = "clickable promote-child-actions"): HTMLElement => {
  document.body.innerHTML = `<test-card-pa ${attributes}>${html}</test-card-pa>`;
  return document.body.firstElementChild as HTMLElement;
};

const state = (host: HTMLElement): (string | null)[] => {
  const card = host.shadowRoot!.querySelector(".mtrl-card")!;
  return [card.getAttribute("role"), card.getAttribute("tabindex")];
};

const article = ["article", null];
const button = ["button", "0"];

test("a clickable m-card gives its button role and tab stop to an action in any slot", () => {
  for (const html of [
    '<a href="/test">Test</a>',
    "<p>Text <button>Test</button></p>",
    '<button slot="media">Test</button>',
    '<button slot="actions">Test</button>',
  ]) {
    expect(state(mount(html))).toEqual(article);
  }
});

test("a clickable m-card stays a button without an action, or without promote-child-actions", () => {
  expect(state(mount("<p>Text</p>"))).toEqual(button);
  expect(state(mount('<a href="/test">Test</a>', "clickable"))).toEqual(button);
});

test("m-card follows an action that is added or removed later", async () => {
  const host = mount("<p>Text</p>");
  const text = host.querySelector("p")!;

  text.innerHTML = '<a href="/test">Test</a>';
  await new Promise(resolve => setTimeout(resolve));
  expect(state(host)).toEqual(article);

  text.textContent = "Text";
  await new Promise(resolve => setTimeout(resolve));
  expect(state(host)).toEqual(button);
});

test("disabling and enabling a promoted m-card gives it no tab stop", () => {
  const host = mount('<a href="/test">Test</a>');
  host.setAttribute("disabled", "");
  expect(state(host)).toEqual(article);
  host.removeAttribute("disabled");
  expect(state(host)).toEqual(article);
});
