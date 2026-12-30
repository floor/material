// test/elements/empty-slot-label.test.ts
//
// An element with a label attribute and a slot fallback must keep showing the
// label (and its accessible name) when the only light-DOM children are empty or
// whitespace text nodes. Svelte renders such nodes as block anchors inside
// every custom element.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { buttonElement } from "../../src/elements/button";
import { checkboxElement } from "../../src/elements/checkbox";
import { createElementClass } from "../../src/elements/define";
import { extendedFabElement } from "../../src/elements/extended-fab";
import { switchElement } from "../../src/elements/switch";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

const elements = [
  ["m-checkbox", checkboxElement.spec],
  ["m-switch", switchElement.spec],
  ["m-button", buttonElement.spec],
  ["m-extended-fab", extendedFabElement.spec],
] as const;

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  for (const [tag, spec] of elements) dom.window.customElements.define(tag, createElementClass(spec as any));
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

// The text a browser shows inside a shadow tree: a slot shows its assigned
// nodes when there are any (even an empty text node hides its fallback), else
// its own fallback children.
const flatText = (node: Node): string => {
  if (node.nodeType === 3) return (node as Text).data;
  if (node.nodeType !== 1 && node.nodeType !== 11) return "";
  if (node.nodeType === 1 && ((node as Element).localName === "style" || (node as Element).localName === "script")) return "";
  if (node.nodeType === 1 && (node as Element).localName === "slot") {
    const slot = node as HTMLSlotElement;
    const assigned = typeof slot.assignedNodes === "function" ? slot.assignedNodes() : [];
    const nodes = assigned.length > 0 ? assigned : Array.from(slot.childNodes);
    return nodes.map(flatText).join("");
  }
  return Array.from(node.childNodes).map(flatText).join("");
};

const create = (tag: string, children: Node[]): HTMLElement => {
  const host = document.createElement(tag);
  host.setAttribute("label", "Accept terms");
  for (const child of children) host.append(child);
  document.body.append(host);
  return host;
};

const svelteLikeChildren = (): Node[] => [
  document.createComment(""),
  document.createComment(""),
  document.createComment(""),
  document.createTextNode(""),
];

for (const [tag] of elements) {
  test(`${tag}: label attribute stays visible with an empty text node child`, () => {
    const host = create(tag, [document.createTextNode("")]);
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
  });

  test(`${tag}: label attribute stays visible with a whitespace text node child`, () => {
    const host = create(tag, [document.createTextNode(" \n\t")]);
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
  });

  test(`${tag}: label attribute stays visible with Svelte's comment anchors and empty text node`, () => {
    const host = create(tag, svelteLikeChildren());
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
  });

  test(`${tag}: light-DOM text still replaces the label attribute`, () => {
    const host = create(tag, [document.createTextNode("Body")]);
    expect(flatText(host.shadowRoot!).trim()).toBe("Body");
  });

  test(`${tag}: an empty text node filled later shows its text, then clearing restores the label`, async () => {
    const node = document.createTextNode("");
    const host = create(tag, [node]);
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
    expect(host.firstChild).toBe(node);
    expect(node.data).toBe("");

    node.data = "Typed";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flatText(host.shadowRoot!).trim()).toBe("Typed");
    expect(host.firstChild).toBe(node);
    expect(node.data).toBe("Typed");

    node.data = " \n ";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
    expect(host.firstChild).toBe(node);
    expect(node.data).toBe(" \n ");
  });

  test(`${tag}: real content removed and a whitespace node left restores the label`, async () => {
    const text = document.createTextNode("Body");
    const host = create(tag, [text]);
    expect(flatText(host.shadowRoot!).trim()).toBe("Body");

    host.removeChild(text);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");

    const space = document.createTextNode(" ");
    host.append(space);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
    expect(host.firstChild).toBe(space);
  });

  test(`${tag}: no child nodes keeps the unnamed slot and shows the label`, () => {
    const host = create(tag, []);
    const slot = host.shadowRoot!.querySelector("slot")!;
    expect(slot.hasAttribute("name")).toBe(false);
    expect(host.childNodes.length).toBe(0);
    expect(flatText(host.shadowRoot!).trim()).toBe("Accept terms");
  });
}
