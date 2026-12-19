// test/components/tooltip/rich-subhead-actions.test.ts
import { describe, test, expect, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "Element", "Node",
  "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent",
]) {
  g[key] = (dom.window as any)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTooltip from "../../../src/components/tooltip";

beforeEach(() => { document.body.innerHTML = ""; });

describe("rich tooltip subhead and actions (#1158, #1159)", () => {
  test("renders structured subhead, supporting text, and action buttons", () => {
    let clicks = 0;
    const tip = createTooltip({
      variant: "rich",
      subhead: "Rich heading",
      text: "Supporting body text",
      actions: [
        { label: "Action", onClick: () => { clicks += 1; } },
        { label: "Docs", href: "https://example.com" },
      ],
    });

    const subhead = tip.element.querySelector(".mtrl-tooltip__subhead");
    expect(subhead?.textContent).toBe("Rich heading");
    expect(subhead?.getAttribute("role")).toBe("heading");
    expect(subhead?.getAttribute("aria-level")).toBe("3");

    const body = tip.element.querySelector(".mtrl-tooltip__supporting-text");
    expect(body?.textContent).toBe("Supporting body text");

    const actions = tip.element.querySelectorAll(".mtrl-tooltip__action");
    expect(actions.length).toBe(2);
    expect(actions[0]?.tagName).toBe("BUTTON");
    expect(actions[0]?.getAttribute("type")).toBe("button");
    expect(actions[0]?.textContent).toBe("Action");
    expect(actions[1]?.tagName).toBe("A");
    expect(actions[1]?.getAttribute("href")).toBe("https://example.com");

    actions[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toBe(1);

    // setText preserves subhead and actions
    tip.setText("Updated copy");
    expect(tip.element.querySelector(".mtrl-tooltip__subhead")?.textContent).toBe("Rich heading");
    expect(tip.element.querySelector(".mtrl-tooltip__supporting-text")?.textContent).toBe("Updated copy");
    expect(tip.element.querySelectorAll(".mtrl-tooltip__action").length).toBe(2);

    // destroy cleans up action click listeners
    const btn = tip.element.querySelector("button.mtrl-tooltip__action")!;
    tip.destroy();
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toBe(1);
  });

  test("setSubhead and setActions update and revert to plain text node when cleared", () => {
    const tip = createTooltip({ variant: "rich", text: "Plain rich text", caret: true });
    expect(tip.element.querySelector(".mtrl-tooltip__subhead")).toBeNull();
    expect(tip.element.querySelector(".mtrl-tooltip__actions")).toBeNull();

    tip.setSubhead("Added heading");
    expect(tip.element.querySelector(".mtrl-tooltip__subhead")?.textContent).toBe("Added heading");
    expect(tip.element.querySelector(".mtrl-tooltip__arrow")).not.toBeNull();

    tip.setActions([{ label: "Confirm" }]);
    expect(tip.element.querySelectorAll(".mtrl-tooltip__action").length).toBe(1);

    tip.setSubhead(undefined).setActions(undefined);
    expect(tip.element.querySelector(".mtrl-tooltip__subhead")).toBeNull();
    expect(tip.element.querySelector(".mtrl-tooltip__actions")).toBeNull();
    expect(tip.getText()).toBe("Plain rich text");
    expect(tip.element.querySelector(".mtrl-tooltip__arrow")).not.toBeNull();
    tip.destroy();
  });
});
