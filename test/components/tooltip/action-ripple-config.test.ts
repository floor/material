// test/components/tooltip/action-ripple-config.test.ts
//
// The ripple configuration the rich tooltip actions resolve, compared against
// next e860ae53c: button actions follow global Button ripple/rippleConfig;
// link actions keep the default ripple regardless of those settings.
import { describe, test, expect, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "Element", "Node", "ShadowRoot",
  "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent", "customElements",
]) {
  g[key] = (dom.window as any)[key];
}
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTooltip from "../../../src/components/tooltip";
import { setComponentDefaults, clearGlobalDefaults } from "../../../src/core/config/global";
import { DEFAULT_RIPPLE_CONFIG } from "../../../src/components/button/constants";

beforeEach(() => {
  document.body.innerHTML = "";
  clearGlobalDefaults();
});

const actionOf = (action: { label: string; href?: string }): HTMLElement => {
  const tip = createTooltip({ variant: "rich", text: "Tip", actions: [action] });
  const element = tip.element.querySelector<HTMLElement>(".mtrl-tooltip__action")!;
  return element;
};

const pressedRippleDuration = (action: HTMLElement): number[] => {
  const view = document.defaultView!;
  const original = view.setTimeout;
  const delays: number[] = [];
  view.setTimeout = ((_handler: TimerHandler, timeout?: number) => {
    if (typeof timeout === "number") delays.push(timeout);
    return 0;
  }) as typeof view.setTimeout;
  try {
    action.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 1, clientY: 1 }));
    document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
  } finally {
    view.setTimeout = original;
  }
  return delays;
};

describe("tooltip action ripple under global Button config (next e860ae53c parity)", () => {
  test("(a) button action with global ripple:false mounts no ripple", () => {
    try {
      setComponentDefaults("button", { ripple: false });
      const action = actionOf({ label: "Action" });
      expect(action.tagName).toBe("BUTTON");
      expect(action.querySelector(".mtrl-ripple")).toBeNull();
    } finally {
      clearGlobalDefaults();
    }
  });

  test("(a) button action with a global rippleConfig duration uses that duration", () => {
    try {
      setComponentDefaults("button", { rippleConfig: { duration: 20 } });
      const action = actionOf({ label: "Action" });
      expect(action.querySelector(".mtrl-ripple")).not.toBeNull();
      expect(pressedRippleDuration(action)).toEqual([20]);
    } finally {
      clearGlobalDefaults();
    }
  });

  test("(b) link action with global ripple:false still mounts the default ripple", () => {
    try {
      setComponentDefaults("button", { ripple: false });
      const action = actionOf({ label: "Docs", href: "https://example.com" });
      expect(action.tagName).toBe("A");
      expect(action.querySelector(".mtrl-ripple")).not.toBeNull();
      expect(pressedRippleDuration(action)).toEqual([DEFAULT_RIPPLE_CONFIG.DURATION]);
    } finally {
      clearGlobalDefaults();
    }
  });

  test("(b) link action keeps the default ripple duration despite a global rippleConfig", () => {
    try {
      setComponentDefaults("button", { rippleConfig: { duration: 20 } });
      const action = actionOf({ label: "Docs", href: "https://example.com" });
      expect(action.querySelector(".mtrl-ripple")).not.toBeNull();
      expect(pressedRippleDuration(action)).toEqual([DEFAULT_RIPPLE_CONFIG.DURATION]);
    } finally {
      clearGlobalDefaults();
    }
  });
});
