// test/components/tooltip/action-destroy-defaults.test.ts
//
// Rich tooltip actions vs global Button defaults and destroy cleanup, compared
// with next b99e85cb3: plain element defaults reach button actions; icon and
// toggle/selected no longer do; destroy removes the button from the detached
// row but leaves links as next did.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "Element", "Node", "ShadowRoot",
  "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent", "customElements",
  "FormData", "SubmitEvent",
]) {
  g[key] = (dom.window as any)[key];
}
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
// JSDOM has no Popover API; the top-layer tooltip placement needs showPopover.
(dom.window.HTMLElement.prototype as any).showPopover = function () {
  (this as any).__popoverOpen = true;
};
(dom.window.HTMLElement.prototype as any).hidePopover = function () {
  (this as any).__popoverOpen = false;
};
const originalMatches = dom.window.Element.prototype.matches;
dom.window.Element.prototype.matches = function (selector: string) {
  if (selector === ":popover-open") return Boolean((this as any).__popoverOpen);
  return originalMatches.call(this, selector);
};

import createTooltip from "../../../src/components/tooltip";
import { setComponentDefaults, clearGlobalDefaults } from "../../../src/core/config/global";

beforeEach(() => {
  document.body.innerHTML = "";
  clearGlobalDefaults();
});
afterEach(() => {
  clearGlobalDefaults();
});

describe("tooltip action destroy and global Button defaults", () => {
  test("destroy removes the button action from the tooltip row, leaving links as on next", () => {
    const tip = createTooltip({
      variant: "rich",
      text: "Tip",
      actions: [
        { label: "Action" },
        { label: "Docs", href: "https://example.com" },
      ],
    });
    const button = tip.element.querySelector<HTMLButtonElement>("button.mtrl-tooltip__action")!;
    const link = tip.element.querySelector<HTMLAnchorElement>("a.mtrl-tooltip__action")!;
    expect(tip.element.contains(button)).toBe(true);
    expect(tip.element.contains(link)).toBe(true);

    tip.destroy();

    // next b99e85cb3: button.destroy() removed the button element; the link
    // action's destroy only detaches its listener and ripple.
    expect(tip.element.contains(button)).toBe(false);
    expect(tip.element.contains(link)).toBe(true);
  });

  test("destroy uses the construction-time action kind even if caller mutates action.href", () => {
    const buttonAction: { label: string; href?: string } = { label: "Action" };
    const linkAction: { label: string; href?: string } = { label: "Docs", href: "https://example.com" };
    const tip = createTooltip({
      variant: "rich",
      text: "Tip",
      actions: [buttonAction, linkAction],
    });
    const row = tip.element.querySelector<HTMLElement>(".mtrl-tooltip__actions")!;
    const button = row.querySelector<HTMLButtonElement>("button.mtrl-tooltip__action")!;
    const link = row.querySelector<HTMLAnchorElement>("a.mtrl-tooltip__action")!;

    buttonAction.href = "https://added.example.com";
    delete linkAction.href;

    tip.destroy();

    expect(row.contains(button)).toBe(false);
    expect(row.contains(link)).toBe(true);
  });

  test("setActions uses the construction-time action kind even if caller mutates action.href", () => {
    const buttonAction: { label: string; href?: string } = { label: "Action" };
    const linkAction: { label: string; href?: string } = { label: "Docs", href: "https://example.com" };
    const tip = createTooltip({
      variant: "rich",
      text: "Tip",
      actions: [buttonAction, linkAction],
    });
    const row = tip.element.querySelector<HTMLElement>(".mtrl-tooltip__actions")!;
    const button = row.querySelector<HTMLButtonElement>("button.mtrl-tooltip__action")!;
    const link = row.querySelector<HTMLAnchorElement>("a.mtrl-tooltip__action")!;

    buttonAction.href = "https://added.example.com";
    delete linkAction.href;

    tip.setActions([{ label: "Next" }]);

    expect(row.contains(button)).toBe(false);
    expect(row.contains(link)).toBe(true);
    tip.destroy();
  });

  test("plain element defaults from global Button config still reach button actions as on next", () => {
    setComponentDefaults("button", {
      id: "global-action-id",
      name: "global-action-name",
      title: "Global action title",
      tabIndex: 3,
      style: { color: "rgb(1, 2, 3)" },
      data: { testid: "global-action-data" },
      role: "menuitem",
      ariaLabel: "Global action aria",
      ariaDescribedBy: "global-desc",
      ariaLabelledBy: "global-label",
      ariaHidden: false,
      value: "global-action-value",
      type: "submit",
      size: "l",
      shape: "square",
    });

    const tip = createTooltip({
      variant: "rich",
      text: "Tip",
      actions: [{ label: "Action" }],
    });
    const button = tip.element.querySelector<HTMLButtonElement>("button.mtrl-tooltip__action")!;

    expect(button.id).toBe("global-action-id");
    expect(button.getAttribute("name")).toBe("global-action-name");
    expect(button.title).toBe("Global action title");
    expect(button.tabIndex).toBe(3);
    expect(button.style.color).toBe("rgb(1, 2, 3)");
    expect(button.dataset.testid).toBe("global-action-data");
    expect(button.getAttribute("role")).toBe("menuitem");
    expect(button.getAttribute("aria-label")).toBe("Global action aria");
    expect(button.getAttribute("aria-describedby")).toBe("global-desc");
    expect(button.getAttribute("aria-labelledby")).toBe("global-label");
    expect(button.getAttribute("aria-hidden")).toBe("false");
    expect(button.getAttribute("value")).toBe("global-action-value");
    expect(button.getAttribute("type")).toBe("submit");
    expect(button.classList.contains("mtrl-button--text")).toBe(true);
    expect(button.classList.contains("mtrl-button--l")).toBe(true);
    expect(button.classList.contains("mtrl-button--square")).toBe(true);
  });

  test("top-layer tooltip action submits its form with global Button type, name and value", () => {
    setComponentDefaults("button", { type: "submit", name: "intent", value: "apply" });
    const form = document.createElement("form");
    const target = document.createElement("button");
    target.type = "button";
    target.textContent = "Target";
    form.append(target);
    document.body.append(form);
    let submits = 0;
    let submitted: FormData | undefined;
    let apply: HTMLButtonElement | undefined;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submits += 1;
      const submitter = (event as SubmitEvent).submitter ?? apply;
      submitted = submitter ? new FormData(form, submitter) : new FormData(form);
    });

    const tip = createTooltip({
      target,
      layer: "top",
      variant: "rich",
      text: "Tip",
      actions: [{ label: "Apply" }],
    });
    expect(form.contains(tip.element)).toBe(true);
    tip.show(true);
    apply = tip.element.querySelector<HTMLButtonElement>("button.mtrl-tooltip__action")!;
    apply.click();

    expect(submits).toBe(1);
    expect(submitted?.get("intent")).toBe("apply");
    tip.destroy();
  });

  test("global Button icon, toggle and selected defaults stay dropped on tooltip actions", () => {
    let clicks = 0;
    setComponentDefaults("button", {
      icon: '<span class="global-icon">G</span>',
      iconDirectional: true,
      iconSize: "l",
      toggle: true,
      selected: true,
      toggleOnClick: true,
    });

    const tip = createTooltip({
      variant: "rich",
      text: "Tip",
      actions: [{ label: "Action", onClick: () => { clicks += 1; } }],
    });
    const button = tip.element.querySelector<HTMLButtonElement>("button.mtrl-tooltip__action")!;

    // On next composeButton ran withIcon/withToggle; the direct builder keeps a
    // tooltip action a plain text button.
    expect(button.querySelector(".global-icon")).toBeNull();
    expect(button.querySelector(".mtrl-button__icon")).toBeNull();
    expect(button.querySelector(".mtrl-icon")).toBeNull();
    expect(button.classList.contains("mtrl-button--icon")).toBe(false);
    expect(button.classList.contains("mtrl-button--toggle")).toBe(false);
    expect(button.classList.contains("mtrl-button--selected")).toBe(false);
    expect(button.hasAttribute("aria-pressed")).toBe(false);

    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toBe(1);
    expect(button.classList.contains("mtrl-button--selected")).toBe(false);
    expect(button.hasAttribute("aria-pressed")).toBe(false);
  });

  test("link actions keep ignoring global Button element and icon defaults", () => {
    setComponentDefaults("button", {
      id: "global-link-id",
      data: { testid: "global-link-data" },
      ariaLabel: "Global link aria",
      icon: '<span class="global-icon">G</span>',
      toggle: true,
      selected: true,
    });
    const tip = createTooltip({
      variant: "rich",
      text: "Tip",
      actions: [{ label: "Docs", href: "https://example.com" }],
    });
    const link = tip.element.querySelector<HTMLAnchorElement>("a.mtrl-tooltip__action")!;

    expect(link.id).toBe("");
    expect(link.dataset.testid).toBeUndefined();
    expect(link.hasAttribute("aria-label")).toBe(false);
    expect(link.querySelector(".global-icon")).toBeNull();
    expect(link.classList.contains("mtrl-button--toggle")).toBe(false);
    expect(link.hasAttribute("aria-pressed")).toBe(false);
  });
});
