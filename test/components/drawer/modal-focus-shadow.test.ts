import { describe, expect, test, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLButtonElement = dom.window.HTMLButtonElement;
g.HTMLAnchorElement = dom.window.HTMLAnchorElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle;
if (typeof g.navigator === "undefined") g.navigator = dom.window.navigator;
if (typeof g.requestAnimationFrame === "undefined") {
  g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0);
  g.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const { createNavigationDrawer } = await import("../../../src/components/drawer");

const markVisible = (el: HTMLElement) => {
  Object.defineProperty(el, "offsetWidth", { value: 80, configurable: true });
  el.getClientRects = () => [{ width: 80, height: 32 }] as unknown as DOMRectList;
};

describe("modal drawer focus containment across shadow roots and slots (#1511)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  test("includes shadow-root buttons and slotted links in Tab and Shift+Tab wrapping", async () => {
    const drawer = createNavigationDrawer({
      variant: "modal",
      headline: "Mail",
      items: [{ id: "inbox", label: "Inbox" }],
    });

    // Shadow host with an inner button as the first tab stop
    const shadowHost = document.createElement("div");
    const sr = shadowHost.attachShadow({ mode: "open" });
    const shadowBtn = document.createElement("button");
    shadowBtn.id = "shadow-btn";
    shadowBtn.textContent = "Compose";
    markVisible(shadowBtn);
    sr.append(shadowBtn);
    drawer.element.prepend(shadowHost);

    // Mark the regular drawer item visible for tabStops
    const inboxItem = drawer.element.querySelector<HTMLElement>("button")!;
    markVisible(inboxItem);

    // Slot element whose assignedElements() returns a slotted link as the last tab stop
    const slotHost = document.createElement("div");
    const slotSr = slotHost.attachShadow({ mode: "open" });
    const slot = document.createElement("slot");
    const slottedLink = document.createElement("a");
    slottedLink.id = "slotted-link";
    slottedLink.href = "#slotted";
    slottedLink.textContent = "Help";
    markVisible(slottedLink);
    slotHost.append(slottedLink);
    (slot as unknown as { assignedElements: () => Element[] }).assignedElements = () => [slottedLink];
    slotSr.append(slot);
    drawer.element.append(slotHost);

    document.body.append(drawer.element);
    drawer.open();
    await new Promise((r) => setTimeout(r, 20));

    // Initial focus lands on the first stop inside the shadow root
    expect(sr.activeElement?.id).toBe("shadow-btn");

    // Shift+Tab from first stop (shadowBtn) wraps to last stop (slottedLink)
    const shiftTab = new dom.window.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe("slotted-link");

    // Tab from last stop (slottedLink) wraps back to first stop (shadowBtn)
    const tab = new dom.window.KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(sr.activeElement?.id).toBe("shadow-btn");

    drawer.destroy();
  });
});
