// Client vnodes. Window is installed before any mtrl import, so `isBrowser`
// is true and `shadow()` returns null: this is the client, not the server.
import { installGlobals } from "../dom-globals";
import type { ButtonElement, ButtonSpec, CarouselElement, CarouselSpec, FabMenuElement, FabMenuSpec, MenuElement, MenuSpec } from "../../src/elements";
import { JSDOM } from "jsdom";
import { expect, test, beforeAll, afterAll } from "bun:test";

const dom = new JSDOM("<!doctype html><html><body><div id='button'></div><div id='carousel'></div><div id='menu'></div><div id='fab'></div></body></html>", {
  url: "https://example.test/",
  pretendToBeVisual: true,
});
const { window } = dom;
const globals = {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  DocumentFragment: window.DocumentFragment,
  navigator: window.navigator,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
};

let restoreDOM: (() => void) | undefined;
let React: typeof import("react");
let createRoot: typeof import("react-dom/client").createRoot;
let createComponent: typeof import("../../src/react/create").createComponent;
let elementDefinitions: typeof import("../../src/elements");

beforeAll(async () => {
  restoreDOM = installGlobals(globals, () => window.close());
  React = await import("react");
  ({ createRoot } = await import("react-dom/client"));
  ({ createComponent } = await import("../../src/react/create"));
  elementDefinitions = await import("../../src/elements");
});
afterAll(() => restoreDOM?.());

const propsOf = async (id: string, node: React.ReactElement): Promise<Record<string, unknown>> => {
  const root = createRoot(document.getElementById(id) as HTMLElement);
  await React.act(async () => { root.render(node); });
  const el = document.querySelector(`#${id} > *`);
  expect(el, id).not.toBeNull();
  const key = Object.keys(el as object).find((name) => name.startsWith("__reactFiber$") || name.startsWith("__reactInternalInstance$"));
  expect(key, `${id} keys ${Object.keys(el as object).join(" ")}`).toBeDefined();
  const fiber = (el as unknown as Record<string, { memoizedProps?: Record<string, unknown> }>)[key as string];
  return fiber?.memoizedProps ?? {};
};

test("the client only suppresses hydration warnings on hosts eligible for SSR", async () => {
  const { buttonElement, carouselElement, fabMenuElement, menuElement } = elementDefinitions;
  const Button = createComponent<ButtonSpec, ButtonElement>(buttonElement.spec, () => "m-button", "MButton");
  const Carousel = createComponent<CarouselSpec, CarouselElement>(carouselElement.spec, () => "m-carousel", "MCarousel");
  const Menu = createComponent<MenuSpec, MenuElement>(menuElement.spec, () => "m-menu", "MMenu");
  const FabMenu = createComponent<FabMenuSpec, FabMenuElement>(fabMenuElement.spec, () => "m-fab-menu", "MFabMenu");
  const button = await propsOf("button", React.createElement(Button, { label: "Save" }, "Save"));
  const carousel = await propsOf("carousel", React.createElement(Carousel, { ariaLabel: "Photos" }));
  const menu = await propsOf("menu", React.createElement(Menu));
  const fab = await propsOf("fab", React.createElement(FabMenu));
  expect(button.suppressHydrationWarning).toBe(true);
  expect(carousel.suppressHydrationWarning).toBe(true);
  expect(menu.suppressHydrationWarning).toBe(true);
  expect(fab.suppressHydrationWarning).toBe(true);
});

test("boolean icons clear the host and a later element is projected again", async () => {
  const { buttonIcon } = await import("../../src/react/direct-slot");
  const { createElementClass } = await import("../../src/elements/define");
  const { buttonElement } = elementDefinitions;
  const ButtonClass = createElementClass(buttonElement.spec);
  Object.defineProperty(ButtonClass.prototype, "attachInternals", { value: undefined });
  window.customElements.define("m-button", ButtonClass);
  const Button = createComponent<ButtonSpec, ButtonElement>(buttonElement.spec, () => "m-button", "Button", false, buttonIcon);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const render = async (icon: boolean | React.ReactElement) => {
    const node = Reflect.apply(React.createElement, React, [Button, { icon, value: false }, "Search"]);
    await React.act(async () => root.render(node));
    return container.querySelector("m-button")!;
  };
  try {
    const glyph = React.createElement("svg");
    const host = await render(glyph);
    expect(host.querySelector('svg[slot="icon"]')).not.toBeNull();
    for (const icon of [false, true]) {
      expect(await render(icon)).toBe(host);
      expect(host.hasAttribute("icon")).toBe(false);
      expect(host.querySelector('[slot="icon"]')).toBeNull();
      expect(host.shadowRoot!.querySelector(".mtrl-button__icon")).toBeNull();
      expect(host.getAttribute("value")).toBe("false");
    }
    expect(await render(glyph)).toBe(host);
    expect(host.shadowRoot!.querySelector('slot[name="icon"]')).not.toBeNull();
  } finally {
    await React.act(async () => root.unmount());
    container.remove();
  }
});

test("a missing icon slot warns once per host until the slot recovers", async () => {
  const { buttonIcon } = await import("../../src/react/direct-slot");
  const Button = createComponent<ButtonSpec, ButtonElement>(elementDefinitions.buttonElement.spec, () => "m-button", "Button", false, buttonIcon);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const warnings: string[] = [];
  const warn = console.warn;
  const render = async (icon: React.ReactElement | string) => {
    const node = Reflect.apply(React.createElement, React, [Button, { icon }, "Search"]);
    await React.act(async () => root.render(React.createElement(React.StrictMode, null, node)));
  };
  const Dropped = () => React.createElement("svg");
  try {
    console.warn = message => warnings.push(String(message));
    await render(React.createElement(Dropped));
    await render(React.createElement(Dropped));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Button icon: no direct child with slot="icon"');
    await render(React.createElement("svg"));
    await render(React.createElement(Dropped));
    expect(warnings).toHaveLength(2);
    await render("markup");
    expect(warnings).toHaveLength(2);
  } finally {
    console.warn = warn;
    await React.act(async () => root.unmount());
  }
});
