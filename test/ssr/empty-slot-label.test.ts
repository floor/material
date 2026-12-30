// test/ssr/empty-slot-label.test.ts
//
// Pre-upgrade HTML from renderElement carries a declarative shadow root; a
// label attribute with only an empty/whitespace text node child must still
// show the label before the element is defined.
import { expect, test } from "bun:test";
import "./css.fixture";
import { JSDOM } from "jsdom";
import { renderElement } from "../../src/ssr";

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

const preUpgradeText = (tag: string, html: string): string => {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
  try {
    const host = dom.window.document.querySelector(tag) as HTMLElement;
    expect(host).not.toBeNull();
    const template = host.querySelector("template[shadowrootmode]") as HTMLTemplateElement | null;
    expect(template).not.toBeNull();
    const root = host.attachShadow({ mode: "open" });
    root.append(...Array.from(template!.content.childNodes));
    template!.remove();
    return flatText(root).trim();
  } finally {
    dom.window.close();
  }
};

for (const tag of ["m-checkbox", "m-switch", "m-button", "m-extended-fab"]) {
  test(`SSR ${tag}: pre-upgrade shadow shows the label over a whitespace text child`, () => {
    const html = renderElement(tag, { label: "Accept terms" }, " ");
    expect(preUpgradeText(tag, html)).toBe("Accept terms");
  });

  test(`SSR ${tag}: pre-upgrade shadow shows the label with no children`, () => {
    const html = renderElement(tag, { label: "Accept terms" }, "");
    expect(preUpgradeText(tag, html)).toBe("Accept terms");
  });

  test(`SSR ${tag}: pre-upgrade shadow still shows real light-DOM text`, () => {
    const html = renderElement(tag, { label: "Accept terms" }, "Body");
    expect(preUpgradeText(tag, html)).toBe("Body");
  });
}
