import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createElementClass } from "../../src/elements/define";
import { dividerElement } from "../../src/elements/divider";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
let restore: () => void;

beforeAll(() => {
  const w = dom.window;
  restore = installGlobals({
    window: w, document: w.document, HTMLElement: w.HTMLElement,
    Element: w.Element, Node: w.Node, Event: w.Event, CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver, getComputedStyle: w.getComputedStyle.bind(w),
  });
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  w.customElements.define("test-divider", createElementClass(dividerElement.spec));
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  dom.window.close();
});

const mount = (attributes: Record<string, string>) => {
  const host = document.createElement("test-divider");
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  document.body.append(host);
  const line = host.shadowRoot!.querySelector("hr")!;
  expect(line).not.toBeNull();
  return { host, line };
};

test("changing and removing full-width insets keeps the same divider line", () => {
  const { host, line } = mount({ "inset-start": "16", "inset-end": "8" });
  const check = (start: string, end: string, width: string) => {
    expect(host.shadowRoot!.querySelector("hr") === line).toBe(true);
    expect(line.style.marginInlineStart).toBe(start);
    expect(line.style.marginInlineEnd).toBe(end);
    expect(line.style.width).toBe(width);
  };

  check("16px", "8px", "calc(100% - 24px)");
  host.setAttribute("inset-start", "24");
  check("24px", "8px", "calc(100% - 32px)");
  host.setAttribute("inset-end", "12");
  check("24px", "12px", "calc(100% - 36px)");
  host.removeAttribute("inset-start");
  check("0px", "12px", "calc(100% - 12px)");
  host.removeAttribute("inset-end");
  check("", "", "100%");
});

test("removing vertical middle-insets restores the variant defaults in place", () => {
  const { host, line } = mount({ orientation: "vertical", variant: "middle-inset", "inset-start": "24" });
  const check = (start: string, end: string, height: string) => {
    expect(host.shadowRoot!.querySelector("hr") === line).toBe(true);
    expect(line.style.marginBlockStart).toBe(start);
    expect(line.style.marginBlockEnd).toBe(end);
    expect(line.style.height).toBe(height);
  };

  check("24px", "16px", "calc(100% - 40px)");
  host.setAttribute("inset-end", "0");
  check("24px", "0px", "calc(100% - 24px)");
  host.setAttribute("inset-end", "invalid");
  check("24px", "16px", "calc(100% - 40px)");
  host.setAttribute("inset-end", "8");
  check("24px", "8px", "calc(100% - 32px)");
  host.removeAttribute("inset-end");
  check("24px", "16px", "calc(100% - 40px)");
  host.removeAttribute("inset-start");
  check("16px", "16px", "calc(100% - 32px)");
});
