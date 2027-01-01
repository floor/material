// test/core/dom/html-policy-paths.test.ts
//
// The shared HTML sink and values that are not strings: every factory option
// and setter that takes markup, with its string control, and what the sink
// writes for each value type. Inert markers: the policy records the text it
// receives and replaces the marker with a distinguishable one.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.customElements = dom.window.customElements;
g.CSSStyleSheet = dom.window.CSSStyleSheet;
g.DocumentFragment = dom.window.DocumentFragment;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
(dom.window as unknown as { matchMedia: unknown }).matchMedia = () => ({
  matches: false, media: "", onchange: null, addListener() {}, removeListener() {},
  addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
});

import { configureHTML, setHTML } from "../../../src/core/dom/html";
import { createButton } from "../../../src/components/button";
import { createSwitch } from "../../../src/components/switch";
import { createDialog } from "../../../src/components/dialog";
import { createCard } from "../../../src/components/card";
import { createTextField } from "../../../src/components/text-field";
import { createSearch } from "../../../src/components/search";
import { createAssistChip, createInputChip } from "../../../src/components/chips";
import { createDrawer } from "../../../src/components/drawer";
import { createMenu } from "../../../src/components/menu";
import { createFabMenu } from "../../../src/components/fab-menu";
import { createNavigationRail } from "../../../src/components/navigation-rail";
import { createList } from "../../../src/components/list";
import { createTabs } from "../../../src/components/tabs";
import { createSelect } from "../../../src/components/select";
import { createSideSheet } from "../../../src/components/side-sheet";
import { createCarousel } from "../../../src/components/carousel";

const MARKER = '<span data-probe="inert">MARK</span>';
const SANITISED = '<span data-probe="inert">SANITISED</span>';
/** A value that is not a string and stringifies to markup. */
const shaped = { toString: () => MARKER };
const untyped = (value: unknown): string => value as string;
/** JSDOM has no layout: a carousel puts its slides in the page, and writes their content, for a strip of 360 px. */
const laidOut = <T>(make: () => T): T => {
  const proto = window.HTMLElement.prototype;
  Object.defineProperty(proto, "clientWidth", { get: () => 360, configurable: true });
  try {
    return make();
  } finally {
    delete (proto as { clientWidth?: number }).clientWidth;
  }
};

let calls: string[] = [];
const sanitizer = (html: string): string => {
  calls.push(html);
  return html.split(MARKER).join(SANITISED);
};
const policy = (): void => {
  calls = [];
  configureHTML({ sanitize: sanitizer });
};

const html = (element: Element | null | undefined): string => element?.innerHTML ?? "";

beforeEach(policy);
afterEach(() => configureHTML(null));

test("the icon sink receives copied markup and still enforces the app policy", () => {
  const source = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  source.setAttribute("viewBox", "0 0 24 24");
  const button = createButton({ text: "Search" });
  calls = [];
  button.setIcon(source);
  expect(calls).toEqual([source.outerHTML]);
  expect(button.getIcon()).toBe(source.outerHTML);
  configureHTML({ sanitize: html => {
    expect(html).toBe(source.outerHTML);
    throw new Error("Rejected artwork");
  } });
  expect(() => button.setIcon(source)).toThrow("Rejected artwork");
  button.destroy();
});

type Path = {
  path: string;
  render: (value: unknown) => Element | null | undefined | Promise<Element | null | undefined>;
  /**
   * What the option does with a value that is not a string: "policy" sends its
   * text through the shared sink's policy; "text" makes it visible text;
   * "refused"/"ignored" do not write it.
   */
  mode: "policy" | "text" | "refused" | "ignored";
};

const paths: Path[] = [
  { path: "button create option icon", mode: "policy", render: (value) => createButton({ icon: untyped(value) }).element },
  { path: "button setIcon", mode: "policy", render: (value) => { const made = createButton({ text: "Send" }); made.setIcon(untyped(value) as never); return made.element; } },
  { path: "switch create option icon", mode: "policy", render: (value) => createSwitch({ icon: untyped(value), checked: false }).element },
  { path: "switch create option unselectedIcon", mode: "policy", render: (value) => createSwitch({ unselectedIcon: untyped(value), checked: false }).element },
  { path: "dialog create option content", mode: "policy", render: (value) => createDialog({ content: untyped(value) }).element },
  { path: "card create option content.html", mode: "policy", render: (value) => createCard({ content: { html: untyped(value) } }).element },
  { path: "text field create option leadingIcon", mode: "policy", render: (value) => createTextField({ leadingIcon: untyped(value), label: "Name" }).element },
  { path: "search create option leadingIcon", mode: "policy", render: (value) => createSearch({ leadingIcon: untyped(value) }).element },
  { path: "chip create option trailingIcon", mode: "policy", render: (value) => createAssistChip({ trailingIcon: untyped(value) } as unknown as Parameters<typeof createAssistChip>[0]).element },
  { path: "input chip create option avatar", mode: "policy", render: (value) => createInputChip({ label: "Ada", avatar: untyped(value) }).element },
  { path: "drawer item icon", mode: "policy", render: (value) => createDrawer({ items: [{ icon: untyped(value), headline: "Inbox" }] } as unknown as Parameters<typeof createDrawer>[0]).element },
  { path: "menu item icon", mode: "policy", render: (value) => createMenu({ opener: document.createElement("button"), items: [{ icon: untyped(value), text: "Open" }] } as unknown as Parameters<typeof createMenu>[0]).element },
  { path: "fab menu closeIcon", mode: "policy", render: (value) => createFabMenu({ closeIcon: untyped(value) } as unknown as Parameters<typeof createFabMenu>[0]).element },
  { path: "navigation rail expandIcon", mode: "policy", render: (value) => createNavigationRail({ expandIcon: untyped(value), items: [] }).element },
  { path: "list item leading icon", mode: "text", render: (value) => createList({ items: [{ headline: "Row", leading: { type: "icon", content: untyped(value) } }] }).element },
  { path: "tabs item icon", mode: "policy", render: (value) => createTabs({ tabs: [{ icon: untyped(value), text: "One", value: "one" }] }).element },
  {
    path: "select option icon", mode: "policy",
    render: async (value) => {
      const made = createSelect({ options: [{ id: "a", text: "A", icon: untyped(value) }] });
      document.body.append(made.element);
      made.open();
      await new Promise((resolve) => setTimeout(resolve, 30));
      return document.body;
    },
  },
  { path: "side sheet content", mode: "ignored", render: (value) => createSideSheet({ content: untyped(value) }).element },
  { path: "carousel slide content", mode: "refused", render: (value) => laidOut(() => createCarousel({ slides: [{ content: untyped(value) }] })).element },
];

describe("markup paths and the HTML policy", () => {
  for (const entry of paths) {
    test(`${entry.path}: a string reaches the policy`, async () => {
      const element = await entry.render(MARKER);
      expect(calls.some((call) => call === MARKER), `${entry.path}: string control`).toBe(true);
      if (entry.path !== "select option icon") expect(html(element)).toContain("SANITISED");
      document.body.replaceChildren();
    });

    test(`${entry.path}: a non-string ${entry.mode === "policy" ? "is converted and passed through the policy" : entry.mode === "text" ? "becomes visible text, not markup" : entry.mode === "refused" ? "is refused by the option" : "is dropped by the option"}`, async () => {
      let thrown: unknown;
      let element: Element | null | undefined;
      try {
        element = await entry.render(shaped);
      } catch (error) {
        thrown = error;
      }
      document.body.replaceChildren();
      if (entry.mode === "refused") {
        expect(thrown).toBeInstanceOf(TypeError);
        return;
      }
      if (entry.mode === "text") {
        expect(thrown).toBeUndefined();
        expect(calls.some((call) => call.includes("MARK")), `${entry.path}: not a sink path`).toBe(false);
        expect(element?.querySelector('[data-probe="inert"]')).toBeNull();
        expect((element as HTMLElement | null)?.textContent).toContain(MARKER);
        return;
      }
      if (entry.mode === "ignored") {
        expect(thrown).toBeUndefined();
        expect(calls.some((call) => call.includes("MARK")), `${entry.path}: the value was dropped without a refusal`).toBe(false);
        expect(html(element)).not.toContain("MARK");
        return;
      }
      // The value is converted once and the policy sees that text.
      expect(thrown).toBeUndefined();
      expect(calls.some((call) => call === MARKER), `${entry.path}: the policy was not called for a non-string`).toBe(true);
    });
  }
});

describe("the shared sink and values that are not strings", () => {
  const sink = (value: unknown, withPolicy = true): { html: string; calls: number; error?: string } => {
    const host = document.createElement("div");
    document.body.append(host);
    calls = [];
    configureHTML(withPolicy ? { sanitize: sanitizer } : null);
    let error: string | undefined;
    // A thrown primitive has no message. Letting it out keeps it from looking
    // like a write that did not throw.
    try {
      setHTML(host, value as string);
    } catch (caught) {
      if (!(caught instanceof Error)) throw caught;
      error = caught.message;
    }
    const result = { html: host.innerHTML, calls: calls.length, ...(error === undefined ? {} : { error }) };
    host.remove();
    return result;
  };

  test("with no policy, every value behaves as it always has", () => {
    expect(sink(null, false)).toEqual({ html: "", calls: 0 });
    expect(sink(undefined, false)).toEqual({ html: "", calls: 0 });
    expect(sink("", false)).toEqual({ html: "", calls: 0 });
    expect(sink("text", false)).toEqual({ html: "text", calls: 0 });
    expect(sink(5, false)).toEqual({ html: "5", calls: 0 });
    expect(sink(0, false)).toEqual({ html: "0", calls: 0 });
    expect(sink(true, false)).toEqual({ html: "true", calls: 0 });
    expect(sink([MARKER], false)).toEqual({ html: MARKER, calls: 0 });
    expect(sink({}, false)).toEqual({ html: "[object Object]", calls: 0 });
    expect(sink(shaped, false)).toEqual({ html: MARKER, calls: 0 });
    expect(sink(new String(MARKER), false)).toEqual({ html: MARKER, calls: 0 });
    expect(sink(document.createElement("b"), false)).toEqual({ html: "[object HTMLElement]", calls: 0 });
    // A branded value is written directly with no policy too, as 3.16.15 did.
    const brand = Symbol("trusted");
    const branded = { [brand]: true, toString: () => MARKER };
    (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes = {
      isHTML: (value: unknown): boolean => !!(value && typeof value === "object" && (value as Record<symbol, unknown>)[brand]),
    };
    try {
      expect(sink(branded, false)).toEqual({ html: MARKER, calls: 0 });
    } finally {
      delete (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes;
    }
  });

  test("with a policy, the value is converted exactly once and the policy gets that string", () => {
    for (const value of [5, 0, true, [MARKER], {}, shaped, new String(MARKER)]) {
      calls = [];
      const host = document.createElement("div");
      setHTML(host, value as string);
      expect(calls, `value ${String(value)}`).toEqual([String(value)]);
    }
    // The conversion is counted: toString runs once, whatever the policy does.
    let conversions = 0;
    const counted = { toString: () => { conversions += 1; return MARKER; } };
    calls = [];
    const host = document.createElement("div");
    setHTML(host, counted as unknown as string);
    expect(conversions).toBe(1);
    expect(calls).toEqual([MARKER]);
  });

  test("native browser controls in the markup are written, through the policy when one is set", () => {
    const controls = '<input type="checkbox" checked name="pick"><button type="button">Send</button><select name="pet"><option>A</option></select>';
    const serialized = '<input type="checkbox" checked="" name="pick"><button type="button">Send</button><select name="pet"><option>A</option></select>';
    const plain = sink(controls, false);
    expect(plain.html).toBe(serialized);
    expect(plain.calls).toBe(0);
    const policed = sink(controls);
    expect(policed.calls).toBe(1);
    // The stand-in policy only rewrites the marker; the controls come through as they were.
    expect(policed.html).toBe(serialized);
  });

  test("a Node is stringified and sent through the policy like any object", () => {
    const node = document.createElement("b");
    calls = [];
    const host = document.createElement("div");
    setHTML(host, node);
    expect(calls).toEqual(["[object HTMLElement]"]);
    expect(host.innerHTML).toBe("[object HTMLElement]");
  });

  test("a polyfill installed after the library has loaded is recognised, at each call", () => {
    // The read is per call: before the polyfill exists the value is text; after
    // it, the polyfill's own isHTML brands it and it is written directly.
    const brand = Symbol("polyfilled");
    const branded = { [brand]: true, toString: () => MARKER };
    const before = sink(branded);
    expect(before.calls).toBe(1);
    (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes = {
      isHTML: (value: unknown): boolean => !!(value && typeof value === "object" && (value as Record<symbol, unknown>)[brand]),
    };
    try {
      const after = sink(branded);
      expect(after.calls).toBe(0);
      expect(after.html).toBe(MARKER);
    } finally {
      delete (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes;
    }
  });

  test("a brand check that does not return exactly true does not make a value trusted", () => {
    const lookalike = { toString: () => MARKER };
    for (const isHTML of [
      () => 1,
      () => "yes",
      () => ({ trusted: true }),
      () => { throw new TypeError("the page's check threw"); },
    ]) {
      (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes = { isHTML };
      try {
        const result = sink(lookalike);
        expect(result.calls, String(isHTML)).toBe(1);
        expect(result.error).toBeUndefined();
      } finally {
        delete (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes;
      }
    }
  });

  test("a branded TrustedHTML is written directly, without the policy", () => {
    const brand = Symbol("trusted");
    const branded = { [brand]: true, toString: () => MARKER };
    (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes = {
      isHTML: (value: unknown): boolean => !!(value && typeof value === "object" && (value as Record<symbol, unknown>)[brand]),
    };
    try {
      calls = [];
      const host = document.createElement("div");
      setHTML(host, branded as unknown as string);
      expect(calls).toEqual([]);
      expect(host.innerHTML).toBe(MARKER);
      const button = createButton();
      Reflect.apply(button.setIcon, button, [branded]);
      expect(calls).toEqual([]);
      expect(button.getIcon()).toBe(MARKER);
      button.destroy();
    } finally {
      delete (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes;
    }
  });

  test("a lookalike that the page's brand check does not recognise goes through the policy", () => {
    const lookalike = { toString: () => MARKER };
    (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes = {
      isHTML: (value: unknown): boolean => !!value && typeof value === "object" && "brand" in (value as object),
    };
    try {
      calls = [];
      const host = document.createElement("div");
      setHTML(host, lookalike as unknown as string);
      expect(calls).toEqual([MARKER]);
      expect(host.innerHTML).toBe(SANITISED);
    } finally {
      delete (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes;
    }
  });

  test("what the policy returns is written as it is", () => {
    for (const [returned, expected] of [
      ["<b>RET</b>", "<b>RET</b>"],
      [{ toString: () => "<i>OBJ</i>" }, "<i>OBJ</i>"],
      [7, "7"],
      [null, ""],
      [undefined, "undefined"],
    ] as const) {
      configureHTML({ sanitize: () => returned as unknown as string });
      const target = document.createElement("div");
      setHTML(target, "input");
      expect(target.innerHTML, `returned ${String(returned)}`).toBe(expected);
    }
  });
});
