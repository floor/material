// test/elements/search-leading-icon.test.ts
//
// <m-search leading-icon> repaints the bar's icon in place: the inner <input>
// stays the same node, removing the attribute returns the default search
// icon, and the open view keeps its back arrow.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { SEARCH_ICONS } from "../../src/components/search/constants";
import { createElementClass } from "../../src/elements/define";
import { searchElement, type SearchElementComponent } from "../../src/elements/search";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const TAG = "leading-icon-search";
const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const w = dom.window;
let restore: (() => void) | undefined;

beforeAll(() => {
  restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, Event: w.Event,
    KeyboardEvent: w.KeyboardEvent, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  registerStyles({ search: "", ripple: "" });
  // A tag no other file defines: the shared spec memoizes its class for the first registry that asks.
  w.customElements.define(TAG, createElementClass(searchElement.spec));
});

afterEach(async () => {
  w.document.body.replaceChildren();
  await flush();
});

afterAll(() => {
  restore?.();
  w.close();
});

const mount = async (attributes: Record<string, string> = {}) => {
  const host = w.document.createElement(TAG) as HTMLElement & SearchElementComponent;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  w.document.body.append(host);
  await flush();
  const root = host.shadowRoot!;
  const input = root.querySelector("input") as HTMLInputElement;
  const leading = () => root.querySelector(".mtrl-search__leading-icon") as HTMLElement;
  return { host, root, input, leading };
};

describe("<m-search> leading-icon", () => {
  test("leading-icon updates in place: the inner input stays the same node", async () => {
    const { host, root, input, leading } = await mount();
    const before = leading().innerHTML;

    host.setAttribute("leading-icon", '<svg data-icon="menu"></svg>');

    expect(root.querySelector("input")).toBe(input);
    expect(input.isConnected).toBe(true);
    expect(leading().innerHTML).toContain('data-icon="menu"');
    expect(leading().innerHTML).not.toBe(before);
  });

  test("removing leading-icon restores the default search icon", async () => {
    const { host, input, leading } = await mount();
    const defaultIcon = leading().innerHTML;
    expect(defaultIcon).toContain(SEARCH_ICONS.SEARCH.match(/<path d="M15\.5[^"]*"/)![0]);

    host.setAttribute("leading-icon", '<svg data-icon="menu"></svg>');
    host.removeAttribute("leading-icon");

    expect(leading().innerHTML).toBe(defaultIcon);
    expect(host.shadowRoot!.querySelector("input")).toBe(input);
  });

  test("while the view is open the back arrow stays, and returns with the new icon on close", async () => {
    const { host, input, leading } = await mount({ "leading-icon": '<svg data-icon="menu"></svg>' });
    const back = SEARCH_ICONS.BACK.match(/<path d="M20 11H7\.83[^"]*"/)![0];

    host.show();
    await flush();
    expect(leading().innerHTML).toContain(back);

    host.setAttribute("leading-icon", '<svg data-icon="other"></svg>');
    expect(host.shadowRoot!.querySelector("input")).toBe(input);
    expect(leading().innerHTML).toContain(back);
    expect(leading().innerHTML).not.toContain('data-icon="other"');

    host.close();
    await flush();
    expect(leading().innerHTML).toContain('data-icon="other"');
    expect(leading().innerHTML).not.toContain(back);
  });
});
