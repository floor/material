import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createTopAppBar from "../../src/components/top-app-bar";
import { appBarElement } from "../../src/elements/app-bar";
import { createElementClass } from "../../src/elements/define";
import { registerStyles } from "../../src/elements/styles";
import { renderElement } from "../../src/ssr/index";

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
  dom.window.customElements.define("test-bar-hl", createElementClass(appBarElement.spec));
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

type Bar = HTMLElement & { component: { element: HTMLElement } };
const mount = (level?: string): Bar => {
  const host = dom.window.document.createElement("test-bar-hl") as unknown as Bar;
  host.setAttribute("headline", "Inbox");
  if (level !== undefined) host.setAttribute("heading-level", level);
  dom.window.document.body.append(host as unknown as Node);
  return host;
};
const headings = (root: Element | ShadowRoot): string[] =>
  [...root.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(heading => `${heading.localName}.${heading.className}`);
const expected = (level: number): string[] => [`h${level}.mtrl-top-app-bar__headline`];

test("the factory renders the level, and h1 without one or with an invalid one", () => {
  expect(headings(createTopAppBar({ title: "Inbox" }).element)).toEqual(expected(1));
  for (const level of [1, 2, 3, 4, 5, 6] as const) {
    expect(headings(createTopAppBar({ title: "Inbox", headingLevel: level }).element)).toEqual(expected(level));
  }
  for (const level of [0, 7, 2.5, NaN, "2", null]) {
    expect(headings(createTopAppBar({ title: "Inbox", headingLevel: level as never }).element)).toEqual(expected(1));
  }
});

test("setHeadingLevel changes the heading in place and later calls reach it", () => {
  for (const type of ["small", "center", "medium", "large", "medium-flexible"] as const) {
    const bar = createTopAppBar({ title: "Inbox", type });
    const next = bar.getHeadlineElement().nextElementSibling;
    expect(bar.setHeadingLevel(2)).toBe(bar);
    expect(headings(bar.element)).toEqual(expected(2));
    expect(bar.getHeadlineElement().localName).toBe("h2");
    expect(bar.getHeadlineElement().nextElementSibling).toBe(next);
    bar.setTitle("Sent").setType("large");
    expect(bar.getTitle()).toBe("Sent");
    expect(headings(bar.element)).toEqual(expected(2));
    bar.setHeadingLevel(9 as never);
    expect(headings(bar.element)).toEqual(expected(1));
    bar.destroy();
  }
});

test("the element renders the level and changes it in place", async () => {
  expect(headings(mount().shadowRoot!)).toEqual(expected(1));
  expect(headings(mount("7").shadowRoot!)).toEqual(expected(1));
  const host = mount("3");
  const { component } = host;
  const slot = host.shadowRoot!.querySelector("h3 > slot");
  expect(headings(host.shadowRoot!)).toEqual(expected(3));
  for (const [value, level] of [["2", 2], ["nine", 1], ["6", 6]] as const) {
    host.setAttribute("heading-level", value);
    expect(headings(host.shadowRoot!)).toEqual(expected(level));
  }
  const heading = host.shadowRoot!.querySelector("h6")!;
  expect(heading.getAttribute("part")).toBe("headline");
  expect(heading.querySelector("slot")).toBe(slot as HTMLSlotElement);
  host.setAttribute("headline", "Sent");
  expect(heading.textContent).toBe("Sent");
  host.removeAttribute("heading-level");
  expect(headings(host.shadowRoot!)).toEqual(expected(1));
  expect(host.component).toBe(component);
});

test("server markup uses the level", () => {
  registerStyles({ ripple: "", "top-app-bar": "" });
  expect(renderElement("m-app-bar", { headline: "Inbox" })).toContain("<h1");
  const markup = renderElement("m-app-bar", { headline: "Inbox", "heading-level": "2" });
  expect(markup).toMatch(/<h2[^>]*mtrl-top-app-bar__headline/);
  expect(markup).not.toContain("<h1");
});
