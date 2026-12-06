// test/components/text-field/rtl.test.ts
//
// The label's geometry mirrors by construction: the pivot is the label's
// centre and the inline inset is logical, so a CSS `direction` - on the page,
// on an ancestor, or inside a shadow root - needs no measured marker and no
// script. These pin that placement stamps no direction class or attribute in
// either variant, so the marker machinery cannot creep back: a marker a fresh
// field does not carry would move the first paint away from the settled one.
import { describe, test, expect, beforeEach, afterAll } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement",
  "HTMLTextAreaElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent",
  "MutationObserver",
]) g[key] = (dom.window as any)[key];
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField from "../../../src/components/text-field";

const ICON = '<svg viewBox="0 0 24 24"></svg>';

// Filled needs something to place for placement to run at all
const mount = (config: Record<string, unknown> = {}) => {
  const field = createTextField({ label: "Name", ...config } as never) as never as Record<string, any>;
  document.body.append(field.element);
  return field;
};

beforeEach(() => { document.body.innerHTML = ""; });
afterAll(() => { dom.window.close(); });

describe("the label mirrors without a direction marker", () => {
  for (const [name, config] of [
    ["a filled field with a leading icon", { variant: "filled", leadingIcon: ICON }],
    ["an outlined field", { variant: "outlined" }],
  ] as const) {
    test(`${name} carries no direction class or attribute when the direction is rtl`, () => {
      const field = mount(config);
      field.element.style.direction = "rtl";

      field.updatePositions();

      expect([...field.element.classList].some(name => name.endsWith("--rtl"))).toBe(false);
      expect(field.element.getAttribute("data-mtrl-dir")).toBeNull();
      field.destroy();
    });

    test(`${name} carries none in ltr either`, () => {
      const field = mount(config);

      field.updatePositions();

      expect([...field.element.classList].some(name => name.endsWith("--rtl"))).toBe(false);
      expect(field.element.getAttribute("data-mtrl-dir")).toBeNull();
      field.destroy();
    });
  }
});
