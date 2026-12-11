import { beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createFocusTrap } from "../../../src/core/dom/focus";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
const win = dom.window;
const doc = win.document;

// Ensure global document / HTMLElement match the JSDOM realm for deepActiveElement
(globalThis as unknown as { document: Document }).document = doc;
(globalThis as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;

describe("createFocusTrap", () => {
  let opener: HTMLButtonElement;
  let modal: HTMLDivElement;
  let first: HTMLButtonElement;
  let last: HTMLButtonElement;

  beforeEach(() => {
    doc.body.innerHTML = "";
    opener = doc.createElement("button");
    opener.id = "opener";
    opener.textContent = "Open";

    modal = doc.createElement("div");
    modal.tabIndex = -1;
    first = doc.createElement("button");
    first.id = "first";
    first.textContent = "First";
    last = doc.createElement("button");
    last.id = "last";
    last.textContent = "Last";
    modal.append(first, last);
    doc.body.append(opener, modal);
    opener.focus();
  });

  test("captures opener, moves initial focus, wraps Tab and Shift+Tab, and restores focus", () => {
    const trap = createFocusTrap(modal, { stops: () => [first, last] });
    expect(trap.active).toBe(false);

    trap.activate();
    expect(trap.active).toBe(true);
    expect(doc.activeElement).toBe(first);

    // Shift+Tab from first wraps to last
    const shiftTab = new win.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    modal.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(last);

    // Tab from last wraps to first
    const tab = new win.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    modal.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(first);

    trap.deactivate(true);
    expect(trap.active).toBe(false);
    expect(doc.activeElement).toBe(opener);
  });

  test("uses fallbackReturn when captured opener is disconnected or body", () => {
    const fallback = doc.createElement("button");
    fallback.id = "fallback";
    doc.body.append(fallback);

    const trap = createFocusTrap(modal, {
      initialFocus: false,
      fallbackReturn: () => fallback,
      stops: () => [first, last],
    });
    trap.activate();
    opener.remove();
    trap.deactivate(true);
    expect(doc.activeElement).toBe(fallback);
  });

  test("reclaims stray focusin events when reclaimFocus is enabled", () => {
    const outside = doc.createElement("button");
    outside.id = "outside";
    doc.body.append(outside);

    const trap = createFocusTrap(modal, {
      reclaimFocus: true,
      stops: () => [first, last],
    });
    trap.activate();
    expect(doc.activeElement).toBe(first);

    outside.focus();
    doc.dispatchEvent(new win.FocusEvent("focusin", { bubbles: true }));
    expect(doc.activeElement).toBe(first);

    trap.deactivate(false);
    expect(trap.active).toBe(false);
  });
});
