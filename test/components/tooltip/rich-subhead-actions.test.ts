// test/components/tooltip/rich-subhead-actions.test.ts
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
import { defineTooltip, type TooltipElement } from "../../../src/elements/tooltip";
import { setComponentDefaults, clearGlobalDefaults } from "../../../src/core/config/global";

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

  test("keyboard Tab from parent lands on action without dismissing, Shift+Tab returns, Escape closes and restores focus", () => {
    const anchor = document.createElement("button");
    anchor.textContent = "Parent";
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    document.body.append(anchor, outside);

    const tip = createTooltip({
      target: anchor,
      variant: "rich",
      subhead: "Heading",
      text: "Supporting copy",
      actions: [{ label: "Learn more" }],
    });

    anchor.focus();
    tip.show(true);
    expect(tip.isVisible()).toBe(true);

    // Tab from parent moves focus onto the first action and keeps the tooltip open.
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    anchor.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    const actionBtn = tip.element.querySelector<HTMLButtonElement>(".mtrl-tooltip__action")!;
    expect(document.activeElement).toBe(actionBtn);
    expect(tip.isVisible()).toBe(true);

    // Blurring target with relatedTarget inside tooltip does not dismiss.
    anchor.dispatchEvent(new FocusEvent("blur", { relatedTarget: actionBtn }));
    expect(tip.isVisible()).toBe(true);

    // Shift+Tab from first action returns focus to parent and keeps tooltip open.
    const shiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    actionBtn.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(anchor);
    expect(tip.isVisible()).toBe(true);

    // Tab back onto action, then Tab past the last action closes tooltip and
    // returns focus to parent without preventDefault() so native Tab advances.
    anchor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(actionBtn);
    const leaveTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    actionBtn.dispatchEvent(leaveTab);
    expect(leaveTab.defaultPrevented).toBe(false);
    expect(tip.isVisible()).toBe(false);
    expect(document.activeElement).toBe(anchor);

    // Re-open, Tab onto action, then Escape closes tooltip and returns focus to parent.
    anchor.focus();
    tip.show(true);
    anchor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(actionBtn);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tip.isVisible()).toBe(false);
    expect(document.activeElement).toBe(anchor);

    // Focus leaving the tooltip to an unrelated control dismisses it.
    tip.show(true);
    anchor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    actionBtn.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outside }));
    expect(tip.isVisible()).toBe(false);

    tip.destroy();
  });

  test("closed factory tooltip is inert, getText() returns supporting text only, and setText() preserves action focus", () => {
    const anchor = document.createElement("button");
    anchor.textContent = "Parent";
    document.body.append(anchor);

    let clicks = 0;
    const tip = createTooltip({
      target: anchor,
      variant: "rich",
      subhead: "Head",
      text: "Body",
      actions: [
        { label: "Learn", onClick: () => { clicks += 1; tip.setText("Updated body"); } },
        { label: "Dismiss" },
      ],
    });

    // Closed factory tooltip must be inert so actions are not in the tab order.
    expect(tip.element.hasAttribute("inert")).toBe(true);
    // getText() returns supporting text only, never HeadBodyLearnDismiss.
    expect(tip.getText()).toBe("Body");
    // Factory rich tooltip sets aria-label to message only (subhead + body, no action labels)
    // so target's aria-describedby does not concatenate button labels.
    expect(tip.element.getAttribute("aria-label")).toBe("Head. Body");

    tip.show(true);
    expect(tip.element.hasAttribute("inert")).toBe(false);

    // Clicking an action after target blur with null relatedTarget (WebKit mouse click) keeps tooltip open so click fires.
    anchor.focus();
    const learnBtn = tip.element.querySelectorAll<HTMLButtonElement>(".mtrl-tooltip__action")[0]!;
    learnBtn.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    anchor.dispatchEvent(new FocusEvent("blur", { relatedTarget: null }));
    expect(tip.isVisible()).toBe(true);
    document.dispatchEvent(new Event("pointerup", { bubbles: true }));

    // Triggering an action whose handler calls setText() must not detach the focused button.
    learnBtn.focus();
    expect(document.activeElement).toBe(learnBtn);
    learnBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toBe(1);
    expect(tip.getText()).toBe("Updated body");
    expect(tip.element.getAttribute("aria-label")).toBe("Head. Updated body");
    expect(document.activeElement).toBe(learnBtn);

    // Calling setActions() while focused preserves tooltip visibility and restores focus to replacement button.
    tip.setActions([{ label: "Saved" }, { label: "Dismiss" }]);
    const savedBtn = tip.element.querySelectorAll<HTMLButtonElement>(".mtrl-tooltip__action")[0]!;
    expect(tip.isVisible()).toBe(true);
    expect(document.activeElement).toBe(savedBtn);

    // Calling setActions([]) while focused hides the tooltip and returns focus to the target quietly.
    tip.setActions([]);
    expect(tip.isVisible()).toBe(false);
    expect(document.activeElement).toBe(anchor);

    tip.hide(true);
    expect(tip.element.hasAttribute("inert")).toBe(true);
    tip.destroy();
  });

  test("Escape on an action keeps the tooltip closed past showDelay", async () => {
    const anchor = document.createElement("button");
    anchor.textContent = "Parent";
    document.body.append(anchor);

    const tip = createTooltip({
      target: anchor,
      variant: "rich",
      subhead: "Head",
      text: "Body",
      showDelay: 30,
      actions: [{ label: "Learn" }],
    });

    anchor.focus();
    tip.show(true);
    anchor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    const actionBtn = tip.element.querySelector<HTMLButtonElement>(".mtrl-tooltip__action")!;
    expect(document.activeElement).toBe(actionBtn);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tip.isVisible()).toBe(false);
    expect(document.activeElement).toBe(anchor);

    await new Promise(resolve => setTimeout(resolve, 80));
    expect(tip.isVisible()).toBe(false);
    tip.destroy();
  });

  test("<m-tooltip> with content text and actions does not loop in MutationObserver", async () => {
    defineTooltip();
    const anchor = document.createElement("button");
    anchor.id = "content-anchor";
    anchor.textContent = "Parent";
    const host = document.createElement("m-tooltip") as TooltipElement;
    host.setAttribute("for", "content-anchor");
    host.setAttribute("variant", "rich");
    host.textContent = "Body from content";
    document.body.append(anchor, host);
    host.actions = [{ label: "Learn" }];
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(host.getAttribute("aria-label")).toBe("Body from content");
    expect(host.shadowRoot?.querySelectorAll(".mtrl-tooltip__action").length).toBe(1);
  });

  test("<m-tooltip> element: blur retargeted to shadow host keeps rich tooltip open for Tab into action", () => {
    defineTooltip();
    const anchor = document.createElement("button");
    anchor.id = "el-rich-anchor";
    anchor.textContent = "Parent";
    const host = document.createElement("m-tooltip") as TooltipElement;
    host.setAttribute("for", "el-rich-anchor");
    host.setAttribute("variant", "rich");
    host.setAttribute("subhead", "Element heading");
    host.setAttribute("text", "Element copy");
    document.body.append(anchor, host);
    host.actions = [{ label: "Element action" }];

    // Host must not be aria-hidden while focusable actions live in its shadow root.
    expect(host.hasAttribute("aria-hidden")).toBe(false);
    // aria-label must not concatenate subhead, body and button labels together.
    expect(host.getAttribute("aria-label")).toBe("Element heading. Element copy");

    const surface = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-tooltip")!;
    const actionBtn = host.shadowRoot!.querySelector<HTMLButtonElement>(".mtrl-tooltip__action")!;
    expect(actionBtn.textContent).toBe("Element action");

    anchor.focus();
    host.show(true);
    expect(surface.classList.contains("mtrl-tooltip--visible")).toBe(true);

    // Tab from parent focuses the action inside shadowRoot, and browsers retarget
    // the parent's blur relatedTarget to the shadow host (<m-tooltip>).
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    anchor.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    anchor.dispatchEvent(new FocusEvent("blur", { relatedTarget: host }));

    expect(surface.classList.contains("mtrl-tooltip--visible")).toBe(true);
    expect(host.shadowRoot!.activeElement).toBe(actionBtn);

    // Escape closes the element's rich tooltip and returns focus to the parent.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(surface.classList.contains("mtrl-tooltip--visible")).toBe(false);
    expect(document.activeElement).toBe(anchor);

    host.remove();
  });

  test("link actions follow the same resolved Button defaults (size and shape) as button actions", () => {
    // Without global defaults, both button and link actions get Button's default size s and shape round.
    clearGlobalDefaults();
    const defaultTip = createTooltip({
      variant: "rich",
      text: "Default actions",
      actions: [
        { label: "Action" },
        { label: "Docs", href: "https://example.com" },
      ],
    });
    const [defBtn, defLink] = Array.from(defaultTip.element.querySelectorAll<HTMLElement>(".mtrl-tooltip__action"));
    expect([...defBtn!.classList].sort()).toEqual([...defLink!.classList].sort());
    expect(defLink!.classList.contains("mtrl-button--s")).toBe(true);
    expect(defLink!.classList.contains("mtrl-button--round")).toBe(true);
    defaultTip.destroy();

    // With Button defaults overridden, both action kinds pick up the same size and shape classes.
    try {
      setComponentDefaults("button", { size: "m", shape: "square" });
      const customTip = createTooltip({
        variant: "rich",
        text: "Custom defaults",
        actions: [
          { label: "Action" },
          { label: "Docs", href: "https://example.com" },
        ],
      });
      const [custBtn, custLink] = Array.from(customTip.element.querySelectorAll<HTMLElement>(".mtrl-tooltip__action"));
      expect(custBtn!.classList.contains("mtrl-button--m")).toBe(true);
      expect(custBtn!.classList.contains("mtrl-button--square")).toBe(true);
      expect([...custLink!.classList].sort()).toEqual([...custBtn!.classList].sort());
      customTip.destroy();
    } finally {
      clearGlobalDefaults();
    }
  });

  test("global button ripple:false removes the button action ripple; link actions keep their default ripple", () => {
    try {
      setComponentDefaults("button", { ripple: false });
      const tip = createTooltip({
        variant: "rich",
        text: "No button ripple",
        actions: [
          { label: "Action" },
          { label: "Docs", href: "https://example.com" },
        ],
      });
      const [button, link] = Array.from(tip.element.querySelectorAll<HTMLElement>(".mtrl-tooltip__action"));
      expect(button!.querySelector(".mtrl-ripple")).toBeNull();
      expect(link!.querySelector(".mtrl-ripple")).not.toBeNull();
      tip.destroy();
    } finally {
      clearGlobalDefaults();
    }
  });

  test("a global button rippleConfig duration controls the button action ripple; link actions keep the default", async () => {
    try {
      setComponentDefaults("button", { rippleConfig: { duration: 20 } });
      const tip = createTooltip({
        variant: "rich",
        text: "Fast button ripple",
        actions: [
          { label: "Action" },
          { label: "Docs", href: "https://example.com" },
        ],
      });
      const [button, link] = Array.from(tip.element.querySelectorAll<HTMLElement>(".mtrl-tooltip__action"));
      for (const action of [button!, link!]) {
        const layer = action.querySelector(".mtrl-ripple");
        expect(layer).not.toBeNull();
        action.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 1, clientY: 1 }));
        expect(layer!.querySelector(".mtrl-ripple-wave")).not.toBeNull();
        document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
      }
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(button!.querySelector(".mtrl-ripple-wave")).toBeNull();
      expect(link!.querySelector(".mtrl-ripple-wave")).not.toBeNull();
      tip.destroy();
    } finally {
      clearGlobalDefaults();
    }
  });

  test("global button type and disabled reach button actions, not link actions", () => {
    try {
      setComponentDefaults("button", { type: "submit", disabled: true });
      const tip = createTooltip({
        variant: "rich",
        text: "Global button state",
        actions: [
          { label: "Action" },
          { label: "Docs", href: "https://example.com" },
        ],
      });
      const [button, link] = Array.from(tip.element.querySelectorAll<HTMLElement>(".mtrl-tooltip__action"));
      expect(button!.tagName).toBe("BUTTON");
      expect(button!.getAttribute("type")).toBe("submit");
      expect(button!.hasAttribute("disabled")).toBe(true);
      expect(button!.classList.contains("mtrl-button--disabled")).toBe(true);
      expect(link!.tagName).toBe("A");
      expect(link!.hasAttribute("disabled")).toBe(false);
      expect(link!.classList.contains("mtrl-button--disabled")).toBe(false);
      tip.destroy();
    } finally {
      clearGlobalDefaults();
    }
  });

  test("global button variant and prefix do not override the action's text variant and library prefix", () => {
    try {
      (setComponentDefaults as (name: string, config: object) => void)("button", { variant: "filled", prefix: "custom" });
      const tip = createTooltip({
        variant: "rich",
        text: "Resolved action classes",
        actions: [
          { label: "Action" },
          { label: "Docs", href: "https://example.com" },
        ],
      });
      for (const action of Array.from(tip.element.querySelectorAll<HTMLElement>(".mtrl-tooltip__action"))) {
        expect(action.classList.contains("mtrl-button--text")).toBe(true);
        expect(action.classList.contains("mtrl-button--filled")).toBe(false);
        expect([...action.classList].some((name) => name.startsWith("custom-"))).toBe(false);
      }
      tip.destroy();
    } finally {
      clearGlobalDefaults();
    }
  });
});
