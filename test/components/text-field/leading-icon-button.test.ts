// test/components/text-field/leading-icon-button.test.ts
//
// `leadingIconLabel` turns the leading icon into a button (M3 text field
// accessibility: Tab lands on the leading icon button, if present, then the
// text field). These tests pin the button's kind, label, DOM position ahead of
// the input, `leading` event, and disabled parity.

import { describe, test, expect, beforeEach, afterAll } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement",
  "HTMLTextAreaElement", "HTMLButtonElement", "Element", "Node", "Event",
  "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver",
]) {
  g[key] = (dom.window as any)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField, { type TextFieldLeadingPayload } from "../../../src/components/text-field";

const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

const mount = (config: Record<string, unknown> = {}) => {
  const field = createTextField({ label: "Name", ...config } as never);
  document.body.append(field.element);
  return field;
};

beforeEach(() => { document.body.innerHTML = ""; });
afterAll(() => { dom.window.close(); });

describe("leadingIconLabel makes the leading icon a button", () => {
  test("the slot is a labelled button before the input in the DOM", () => {
    const field = mount({ leadingIcon: ICON, leadingIconLabel: "Open menu" });
    const icon = field.leadingIcon as unknown as HTMLButtonElement;
    expect(icon.tagName).toBe("BUTTON");
    expect(icon.type).toBe("button");
    expect(icon.getAttribute("aria-label")).toBe("Open menu");
    expect(icon.className).toContain("mtrl-text-field__leading-icon--button");
    // Tab order: the button precedes the input among the field's children
    const fieldEl = field.element.querySelector(".mtrl-text-field__field")!;
    const kids = Array.from(fieldEl.children);
    expect(kids.indexOf(icon)).toBeLessThan(kids.indexOf(field.input as unknown as Element));
  });

  test("activating it emits `leading` with the value and the click", () => {
    const seen: TextFieldLeadingPayload[] = [];
    const field = mount({ leadingIcon: ICON, leadingIconLabel: "Microphone", onLeadingClick: (p: TextFieldLeadingPayload) => seen.push(p) });
    field.setValue("hello");
    (field.leadingIcon as unknown as HTMLButtonElement).click();
    expect(seen).toEqual([{ value: "hello", event: expect.anything() }]);
  });

  test("without a label the icon stays a decorative span", () => {
    const field = mount({ leadingIcon: ICON });
    const icon = field.leadingIcon as unknown as HTMLElement;
    expect(icon.tagName).toBe("SPAN");
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.className).not.toContain("--button");
  });

  test("setLeadingIcon's label turns an existing icon into a button and back", () => {
    const field = mount({ leadingIcon: ICON });
    field.setLeadingIcon(ICON, "Pick date");
    let icon = field.leadingIcon as unknown as HTMLElement;
    expect(icon.tagName).toBe("BUTTON");
    expect(icon.getAttribute("aria-label")).toBe("Pick date");
    const fieldEl = field.element.querySelector(".mtrl-text-field__field")!;
    expect(Array.from(fieldEl.children).indexOf(icon)).toBeLessThan(Array.from(fieldEl.children).indexOf(field.input as unknown as Element));

    field.setLeadingIcon(ICON, "");
    icon = field.leadingIcon as unknown as HTMLElement;
    expect(icon.tagName).toBe("SPAN");
    expect(icon.getAttribute("aria-hidden")).toBe("true");
  });

  test("the button is disabled with the field and enabled again", () => {
    const field = mount({ leadingIcon: ICON, leadingIconLabel: "Open menu" });
    const icon = field.leadingIcon as unknown as HTMLButtonElement;
    expect(icon.disabled).toBe(false);
    field.disable();
    expect(icon.disabled).toBe(true);
    expect(field.input.disabled).toBe(true);
    field.enable();
    expect(icon.disabled).toBe(false);
  });

  test("a field created disabled starts with a disabled button that does not emit", () => {
    const seen: unknown[] = [];
    const field = mount({ leadingIcon: ICON, leadingIconLabel: "Open menu", disabled: true, onLeadingClick: (p: unknown) => seen.push(p) });
    const icon = field.leadingIcon as unknown as HTMLButtonElement;
    expect(icon.disabled).toBe(true);
    icon.click();
    expect(seen).toEqual([]);
  });
});
