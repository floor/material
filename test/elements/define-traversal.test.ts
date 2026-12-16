// test/elements/define-traversal.test.ts
//
// The collection-free element walk (elements/define) and icon-name check
// (core/compose/features/icon-slot): the same parts, aliases, template
// cleanup, slot fallback and accessible-name results as the array-based walk.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { checkboxElement, type CheckboxElement } from "../../src/elements/checkbox";
import { switchElement, type SwitchElement } from "../../src/elements/switch";
import { createElementClass, type ElementComponent, type ElementSpec } from "../../src/elements/define";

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
let tagCounter = 0;
const register = <C extends ElementComponent>(spec: ElementSpec<C>): string => {
  const tag = `tr-${tagCounter++}-${spec.name}`;
  dom.window.customElements.define(tag, createElementClass(spec));
  return tag;
};
let checkboxTag = "";
let switchTag = "";

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  checkboxTag = register(checkboxElement.spec);
  switchTag = register(switchElement.spec);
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

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const partsOf = (root: ShadowRoot): Array<{ tag: string; part: string | null }> => {
  const rows: Array<{ tag: string; part: string | null }> = [];
  const walk = (node: Element): void => {
    rows.push({ tag: node.localName, part: node.getAttribute("part") });
    for (let child = node.firstElementChild; child; child = child.nextElementSibling) walk(child);
  };
  for (let child = root.firstElementChild; child; child = child.nextElementSibling) walk(child);
  // A shared test process may have registered sheets: the style fallback path
  // inserts a style element, which is not part of the factory's markup.
  return rows.filter((row) => row.tag !== "style");
};

describe("the shadow-part walk", () => {
  test("names every classed node depth-first, preserves a matching part and removes a stale classless part", async () => {
    let root: HTMLElement | null = null;
    const tag = register({
      name: "traverse",
      create: () => {
        const element = document.createElement("div");
        element.className = "mtrl-traverse mtrl-traverse--variant";
        const head = document.createElement("div");
        head.className = "mtrl-traverse__head";
        const deep = document.createElement("span");
        deep.className = "mtrl-traverse__deep";
        head.append(deep);
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "mtrl-traverse__svg");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("class", "mtrl-traverse__svg-path");
        svg.append(path);
        const ghost = document.createElement("span");
        ghost.setAttribute("part", "stale");
        const custom = document.createElement("span");
        custom.className = "custom";
        custom.setAttribute("part", "custom-stale");
        const same = document.createElement("span");
        same.className = "mtrl-traverse__same";
        same.setAttribute("part", "same");
        const duplicate = document.createElement("span");
        duplicate.className = "mtrl-traverse";
        element.append(head, svg, ghost, custom, same, duplicate);
        root = element;
        return { element, destroy: () => {} };
      },
      styles: [],
    });
    const host = document.createElement(tag);
    document.body.append(host);
    expect(partsOf(host.shadowRoot!).map((row) => `${row.tag}:${row.part ?? ""}`)).toEqual([
      "div:traverse",
      "div:head",
      "span:deep",
      "svg:svg",
      "path:svg-path",
      "span:",
      "span:",
      "span:same",
      "span:traverse",
    ]);

    // The observer names later insertions, including descendants.
    const late = document.createElement("div");
    late.className = "mtrl-traverse__late";
    const lateChild = document.createElement("span");
    lateChild.className = "mtrl-traverse__late-child";
    late.append(lateChild);
    const lateStale = document.createElement("span");
    lateStale.setAttribute("part", "gone");
    root!.append(late, lateStale);
    await flush();
    expect(late.getAttribute("part")).toBe("late");
    expect(lateChild.getAttribute("part")).toBe("late-child");
    expect(lateStale.hasAttribute("part")).toBe(false);
  });

  test("checkbox and switch name the same nested parts and aliases", () => {
    const cb = document.createElement(checkboxTag) as CheckboxElement;
    cb.textContent = "Accept";
    document.body.append(cb);
    const cbRoot = cb.shadowRoot!;
    expect(cbRoot.querySelector(".mtrl-checkbox")?.getAttribute("part")?.split(" ")).toContain("checkbox");
    expect(cbRoot.querySelector(".mtrl-checkbox__input")?.getAttribute("part")).toBe("input");
    expect(cbRoot.querySelector(".mtrl-checkbox__icon")?.getAttribute("part")).toBe("icon");
    expect(cbRoot.querySelector(".mtrl-checkbox__label")?.getAttribute("part")).toBe("label");
    expect(cbRoot.querySelector("svg")?.hasAttribute("part")).toBe(false);
    expect(cbRoot.querySelector("path")?.hasAttribute("part")).toBe(false);
    expect(cbRoot.querySelector("slot")?.hasAttribute("part")).toBe(false);

    const sw = document.createElement(switchTag) as SwitchElement;
    sw.textContent = "Dark";
    document.body.append(sw);
    const swRoot = sw.shadowRoot!;
    expect(swRoot.querySelector(".mtrl-switch")?.getAttribute("part")?.split(" ")).toContain("switch");
    expect(swRoot.querySelector(".mtrl-switch__container")?.getAttribute("part")).toBe("container");
    expect(swRoot.querySelector(".mtrl-switch__content")?.getAttribute("part")).toBe("content");
    expect(swRoot.querySelector(".mtrl-switch__label")?.getAttribute("part")).toBe("label");
    expect(swRoot.querySelector(".mtrl-switch__input")?.getAttribute("part")).toBe("input");
    expect(swRoot.querySelector(".mtrl-switch__track")?.getAttribute("part")).toBe("track");
    expect(swRoot.querySelector(".mtrl-switch__thumb")?.getAttribute("part")).toBe("thumb");
    expect(swRoot.querySelector(".mtrl-switch__thumb-icon")?.getAttribute("part")).toBe("thumb-icon");
    expect(swRoot.querySelector("svg")?.hasAttribute("part")).toBe(false);
    expect(swRoot.querySelector("polyline")?.hasAttribute("part")).toBe(false);
    expect(swRoot.querySelector("slot")?.hasAttribute("part")).toBe(false);
  });
});

describe("declarative template cleanup, host content and slot fallback", () => {
  const slotSpec = (received: unknown[]): ElementSpec<{ element: HTMLElement; destroy: () => void }> => ({
    name: "slot-probe",
    create: (config) => {
      received.push(config.label);
      const element = document.createElement("div");
      element.className = "mtrl-slot-probe";
      if (config.label instanceof Node) element.append(config.label);
      return { element, destroy: () => {} };
    },
    styles: [],
    slot: { attribute: "label", config: "label" },
  });

  test("a comment and whitespace are not content; a nonblank text node and an element are", () => {
    const commentReceived: unknown[] = [];
    const commentTag = register(slotSpec(commentReceived));
    const commentHost = document.createElement(commentTag) as HTMLElement;
    commentHost.append(document.createComment("empty"), "   ");
    document.body.append(commentHost);
    expect(commentReceived[0]).toBeUndefined();
    expect(commentHost.shadowRoot?.querySelector("slot")).toBeNull();

    const textReceived: unknown[] = [];
    const textTag = register(slotSpec(textReceived));
    const textHost = document.createElement(textTag) as HTMLElement;
    textHost.textContent = "Name";
    document.body.append(textHost);
    const textSlot = textReceived[0] as HTMLSlotElement;
    expect(textSlot.localName).toBe("slot");
    expect(textSlot.childNodes.length).toBe(0);
    expect(textHost.shadowRoot?.querySelector("slot")).toBe(textSlot);

    const elementReceived: unknown[] = [];
    const elementTag = register(slotSpec(elementReceived));
    const elementHost = document.createElement(elementTag) as HTMLElement;
    elementHost.append(document.createElement("span"));
    document.body.append(elementHost);
    expect((elementReceived[0] as HTMLSlotElement).localName).toBe("slot");
  });

  test("declarative templates are removed and kept templates, text and siblings remain", () => {
    const received: unknown[] = [];
    const tag = register(slotSpec(received));
    const withTemplate = document.createElement(tag) as HTMLElement;
    const declarative = document.createElement("template");
    declarative.setAttribute("shadowrootmode", "open");
    withTemplate.append(declarative);
    document.body.append(withTemplate);
    expect(declarative.parentNode).toBeNull();
    expect(received[0]).toBeUndefined();
    expect(withTemplate.shadowRoot?.querySelector("slot")).toBeNull();

    received.length = 0;
    const mixed = document.createElement(tag) as HTMLElement;
    const keep = document.createElement("span");
    const first = document.createElement("template");
    first.setAttribute("shadowrootmode", "open");
    const second = document.createElement("template");
    second.setAttribute("shadowrootmode", "open");
    const ordinary = document.createElement("template");
    mixed.append("Keep", first, keep, second, ordinary);
    document.body.append(mixed);
    expect(first.parentNode).toBeNull();
    expect(second.parentNode).toBeNull();
    expect(ordinary.parentNode).toBe(mixed);
    expect(keep.parentNode).toBe(mixed);
    expect(mixed.textContent?.startsWith("Keep")).toBe(true);
    const slot = received[0] as HTMLSlotElement;
    expect(slot.localName).toBe("slot");
  });

  test("slot fallback text is set only when non-empty", () => {
    const received: unknown[] = [];
    const tag = register(slotSpec(received));
    const fallback = document.createElement(tag) as HTMLElement;
    fallback.setAttribute("label", "Fallback");
    document.body.append(fallback);
    const slot = received[0] as HTMLSlotElement;
    expect(slot.localName).toBe("slot");
    expect(slot.textContent).toBe("Fallback");
    expect(slot.childNodes.length).toBe(1);

    received.length = 0;
    const empty = document.createElement(tag) as HTMLElement;
    empty.setAttribute("label", "");
    empty.textContent = "Name";
    document.body.append(empty);
    const emptySlot = received[0] as HTMLSlotElement;
    expect(emptySlot.localName).toBe("slot");
    expect(emptySlot.textContent).toBe("");
    expect(emptySlot.childNodes.length).toBe(0);
  });
});

describe("the icon-name check keeps its accessible-name results", () => {
  const iconHidden = (host: CheckboxElement): string | null =>
    host.shadowRoot?.querySelector(".mtrl-checkbox__icon")?.getAttribute("aria-hidden") ?? null;

  const make = (): CheckboxElement => document.createElement(checkboxTag) as CheckboxElement;

  test("text, nested labels, fallback and explicit names hide the decorative icon; whitespace and comments do not", () => {
    const text = make();
    text.textContent = "Accept";
    document.body.append(text);
    expect(iconHidden(text)).toBe("true");

    const nested = make();
    const label = document.createElement("span");
    const inner = document.createElement("b");
    inner.textContent = "Accept";
    label.append(inner);
    nested.append(label);
    document.body.append(nested);
    expect(iconHidden(nested)).toBe("true");

    const aria = make();
    aria.setAttribute("aria-label", "Accept");
    document.body.append(aria);
    expect(iconHidden(aria)).toBe("true");

    const whitespace = make();
    whitespace.textContent = "   ";
    document.body.append(whitespace);
    expect(iconHidden(whitespace)).toBeNull();

    const comment = make();
    comment.append(document.createComment("Accept"));
    document.body.append(comment);
    expect(iconHidden(comment)).toBeNull();

    const fallback = make();
    fallback.setAttribute("label", "Accept");
    document.body.append(fallback);
    expect(iconHidden(fallback)).toBe("true");
  });

  test("late light DOM updates the decoration and a removed label clears it", async () => {
    const host = make();
    document.body.append(host);
    expect(iconHidden(host)).toBeNull();

    const label = document.createTextNode("Accept");
    host.append(label);
    await flush();
    expect(iconHidden(host)).toBe("true");

    label.remove();
    await flush();
    expect(iconHidden(host)).toBeNull();
  });
});
