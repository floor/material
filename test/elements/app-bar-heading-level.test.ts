import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createTopAppBar from "../../src/components/top-app-bar";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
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
  clearGlobalDefaults();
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

for (const enabled of [false, true]) {
  const source = enabled ? "library" : "app";
  for (const [attribute, option] of [["no-scroll", "scrollable"], ["no-compress", "compressible"]] as const) {
    test(`${attribute} respects the ${source} default across rebuilds`, async () => {
      if (!enabled) {
        const setDefaults = setComponentDefaults as (name: string, config: object) => void;
        setDefaults("top-app-bar", { [option]: false });
      }
      const host = mount();
      host.setAttribute("type", "medium");
      const read = async () => {
        await new Promise<void>(resolve => dom.window.requestAnimationFrame(() => resolve()));
        const classes = host.component.element.classList;
        if (option === "compressible") return classes.contains("mtrl-top-app-bar--compressible");
        Object.defineProperty(dom.window, "scrollY", { value: 100, configurable: true });
        dom.window.dispatchEvent(new dom.window.Event("scroll"));
        const scrolled = classes.contains("mtrl-top-app-bar--scrolled");
        Object.defineProperty(dom.window, "scrollY", { value: 0, configurable: true });
        dom.window.dispatchEvent(new dom.window.Event("scroll"));
        return scrolled;
      };
      const initial = await read();
      host.setAttribute(attribute, "");
      const suppressed = await read();
      host.removeAttribute(attribute);
      const restored = await read();
      host.setAttribute("scroll-target", "list");
      host.removeAttribute("scroll-target");
      expect([initial, suppressed, restored, await read()]).toEqual([enabled, false, enabled, enabled]);
    });
  }
}

const flexibleBar = () => {
  const target = document.createElement("div");
  target.id = "list";
  document.body.append(target);
  const host = mount();
  host.setAttribute("type", "medium-flexible");
  host.setAttribute("scroll-target", target.id);
  const scroll = (position: number) => {
    target.scrollTop = position;
    target.dispatchEvent(new dom.window.Event("scroll"));
    return host.component.element.classList.contains("mtrl-top-app-bar--scrolled");
  };
  return { host, scroll };
};

test("an explicit scroll target overrides scrollable: false", () => {
  const setDefaults = setComponentDefaults as (name: string, config: object) => void;
  setDefaults("top-app-bar", { scrollable: false });
  const { scroll } = flexibleBar();
  expect([scroll(100), scroll(0)]).toEqual([true, false]);
});

test("a scroll target respects a default of compressible: false", () => {
  const setDefaults = setComponentDefaults as (name: string, config: object) => void;
  setDefaults("top-app-bar", { compressible: false });
  const { scroll } = flexibleBar();
  expect([scroll(100), scroll(1), scroll(0)]).toEqual([true, false, false]);
});

test("a compressible flexible bar stays small until its scroll target reaches zero", () => {
  const { host, scroll } = flexibleBar();
  expect([scroll(100), scroll(1), scroll(0)]).toEqual([true, true, false]);
  host.setAttribute("no-compress", "");
  expect([scroll(100), scroll(1), scroll(0)]).toEqual([true, false, false]);
});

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
