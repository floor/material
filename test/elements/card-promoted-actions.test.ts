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
const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  dom.window.customElements.define("test-card-actions", createElementClass(cardElement.spec));
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await wait();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const mount = (markup: string, attrs: Record<string, string> = {}) => {
  const host = document.createElement("test-card-actions");
  for (const [name, value] of Object.entries({ clickable: "", "promote-child-actions": "", headline: "Card", ...attrs })) {
    host.setAttribute(name, value);
  }
  host.innerHTML = markup;
  document.body.append(host);
  return host;
};

const card = (host: Element) => host.shadowRoot!.querySelector(".mtrl-card")!;

test("a promoted element with light-DOM actions is an article in every slot", () => {
  const cases = [
    '<a href="/test">Test</a>',
    "<p>Body</p><button>Share</button>",
    '<button slot="actions">Share</button>',
    '<button slot="header-action">More</button><p>Body</p>',
  ];
  for (const markup of cases) {
    const host = mount(markup);
    expect(card(host).getAttribute("role"), markup).toBe("article");
    expect(card(host).hasAttribute("tabindex"), markup).toBe(false);
  }
});

test("a promoted element without an action stays a clickable button", () => {
  const host = mount("<p>Body</p>");
  expect(card(host).getAttribute("role")).toBe("button");
  expect(card(host).getAttribute("tabindex")).toBe("0");
});

test("without promote-child-actions a clickable element with an action stays a button", () => {
  const host = document.createElement("test-card-actions");
  host.setAttribute("clickable", "");
  host.setAttribute("headline", "Card");
  host.innerHTML = "<button>Share</button>";
  document.body.append(host);
  expect(card(host).getAttribute("role")).toBe("button");
  expect(card(host).getAttribute("tabindex")).toBe("0");
});

test("a promoted element follows light-DOM actions arriving and leaving", async () => {
  const host = mount("<p>Body</p>");
  expect(card(host).getAttribute("role")).toBe("button");
  const action = document.createElement("button");
  action.textContent = "Share";
  host.append(action);
  await wait();
  expect(card(host).getAttribute("role")).toBe("article");
  expect(card(host).hasAttribute("tabindex")).toBe(false);
  action.remove();
  await wait();
  expect(card(host).getAttribute("role")).toBe("button");
  expect(card(host).getAttribute("tabindex")).toBe("0");
});

test("a promoted element promotes when a named actions slot appears and restores when it leaves", async () => {
  const host = mount("<p>Body</p>");
  const action = document.createElement("button");
  action.slot = "actions";
  action.textContent = "Share";
  host.append(action);
  await wait();
  expect(card(host).getAttribute("role")).toBe("article");
  expect(card(host).hasAttribute("tabindex")).toBe(false);
  action.remove();
  await wait();
  expect(card(host).getAttribute("role")).toBe("button");
  expect(card(host).getAttribute("tabindex")).toBe("0");
});

test("disabled preserves the article role and re-enabling does not restore a tab stop", async () => {
  const host = mount('<a href="/test">Test</a>');
  host.setAttribute("disabled", "");
  await wait();
  expect(card(host).getAttribute("role")).toBe("article");
  expect(card(host).hasAttribute("tabindex")).toBe(false);
  expect(card(host).getAttribute("aria-disabled")).toBe("true");
  host.removeAttribute("disabled");
  await wait();
  expect(card(host).getAttribute("role")).toBe("article");
  expect(card(host).hasAttribute("tabindex")).toBe(false);
  expect(card(host).hasAttribute("aria-disabled")).toBe(false);
});
