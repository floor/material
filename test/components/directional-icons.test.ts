import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement",
  "HTMLTextAreaElement", "Element", "Node", "Event", "MouseEvent",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver",
]) {
  g[key] = (dom.window as unknown as Record<string, unknown>)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createButton from "../../src/components/button";
import createIconButton from "../../src/components/icon-button";
import createFab from "../../src/components/fab";
import createExtendedFab from "../../src/components/extended-fab";
import createNavigationRail from "../../src/components/navigation-rail";
import createDrawer from "../../src/components/drawer";
import { renderListRow } from "../../src/components/list/row";
import createMenu from "../../src/components/menu";
import createChip from "../../src/components/chips/chip/chip";
import { createTab } from "../../src/components/tabs/tab";
import createTextField from "../../src/components/text-field";

const ARROW = '<svg viewBox="0 0 24 24"><rect x="2" y="8" width="6" height="8"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>';

describe("RO1 directional icons", () => {
  test("button, fab, extended-fab, and tab apply .mtrl-icon--directional only when iconDirectional is true", () => {
    const btnDir = createButton({ text: "Back", icon: ARROW, iconDirectional: true });
    const btnPlain = createButton({ text: "Clock", icon: CHECK });
    expect(btnDir.element.querySelector(".mtrl-button__icon")?.classList.contains("mtrl-icon--directional")).toBe(true);
    expect(btnPlain.element.querySelector(".mtrl-button__icon")?.classList.contains("mtrl-icon--directional")).toBe(false);

    const fab = createFab({ icon: ARROW, iconDirectional: true, ariaLabel: "Send" });
    expect(fab.element.querySelector(".mtrl-fab__icon")?.classList.contains("mtrl-icon--directional")).toBe(true);

    const efab = createExtendedFab({ text: "Send", icon: ARROW, iconDirectional: true });
    expect(efab.element.querySelector(".mtrl-extended-fab__icon")?.classList.contains("mtrl-icon--directional")).toBe(true);

    const tab = createTab({ text: "Forward", icon: ARROW, iconDirectional: true });
    expect(tab.element.querySelector(".mtrl-button__icon")?.classList.contains("mtrl-icon--directional")).toBe(true);
  });

  test("icon-button toggle switches directional marker independently between unselected and selected icons", () => {
    const ib = createIconButton({
      icon: ARROW,
      iconDirectional: true,
      selectedIcon: CHECK,
      selectedIconDirectional: false,
      toggle: true,
      ariaLabel: "Send",
    });
    const iconEl = () => ib.element.querySelector(".mtrl-icon-button__icon")!;
    expect(iconEl().classList.contains("mtrl-icon--directional")).toBe(true);
    ib.select();
    expect(iconEl().classList.contains("mtrl-icon--directional")).toBe(false);
    ib.deselect();
    expect(iconEl().classList.contains("mtrl-icon--directional")).toBe(true);
  });

  test("navigation-rail and drawer recompute directional marker when active destination toggles", () => {
    const rail = createNavigationRail({
      items: [
        { id: "a", label: "Send", icon: ARROW, iconDirectional: true, activeIcon: CHECK, activeIconDirectional: false },
        { id: "b", label: "Help", icon: CHECK },
      ],
      active: "b",
    });
    const aIcon = () => rail.element.querySelector('[data-id="a"] .mtrl-navigation-rail__icon')!;
    expect(aIcon().classList.contains("mtrl-icon--directional")).toBe(true);
    rail.setActive("a");
    expect(aIcon().classList.contains("mtrl-icon--directional")).toBe(false);

    const drawer = createDrawer({
      items: [
        { id: "a", label: "Send", icon: ARROW, iconDirectional: true, activeIcon: CHECK, activeIconDirectional: false },
        { id: "b", label: "Home", icon: CHECK, active: true },
      ],
    });
    const dIcon = () => drawer.element.querySelector('[data-id="a"] .mtrl-drawer__item-icon')!;
    expect(dIcon().classList.contains("mtrl-icon--directional")).toBe(true);
    drawer.setActive("a");
    expect(dIcon().classList.contains("mtrl-icon--directional")).toBe(false);
  });

  test("list pooled row reuse recomputes directional marker on icon slots", () => {
    const row = renderListRow({
      headline: "Next",
      leading: { type: "icon", content: ARROW, directional: true },
      trailing: { type: "icon", content: CHECK },
    });
    expect(row.querySelector(".mtrl-list__leading")?.classList.contains("mtrl-icon--directional")).toBe(true);
    expect(row.querySelector(".mtrl-list__trailing")?.classList.contains("mtrl-icon--directional")).toBe(false);

    // Reuse the same row element for a non-directional item
    renderListRow({
      headline: "Clock",
      leading: { type: "icon", content: CHECK },
    }, row);
    expect(row.querySelector(".mtrl-list__leading")?.classList.contains("mtrl-icon--directional")).toBe(false);
  });

  test("menu, chips, and text-field (decorative & button trailing) apply directional marker cleanly", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const menu = createMenu({
      opener,
      items: [
        { id: "m1", text: "Reply", icon: ARROW, iconDirectional: true, trailingIcon: ARROW, trailingIconDirectional: true },
        { id: "m2", text: "Refresh", icon: CHECK },
      ],
    });
    expect(menu.element.querySelector('[data-id="m1"] .mtrl-menu__item-icon')?.classList.contains("mtrl-icon--directional")).toBe(true);
    expect(menu.element.querySelector('[data-id="m1"] .mtrl-menu__item-trailing-icon')?.classList.contains("mtrl-icon--directional")).toBe(true);
    expect(menu.element.querySelector('[data-id="m2"] .mtrl-menu__item-icon')?.classList.contains("mtrl-icon--directional")).toBe(false);
    menu.destroy();
    opener.remove();

    const chip = createChip({ label: "Go", leadingIcon: ARROW, leadingIconDirectional: true, trailingIcon: CHECK });
    expect(chip.element.querySelector(".mtrl-chip__leading-icon")?.classList.contains("mtrl-icon--directional")).toBe(true);
    expect(chip.element.querySelector(".mtrl-chip__trailing-icon")?.classList.contains("mtrl-icon--directional")).toBe(false);

    const tfDec = createTextField({
      label: "Search",
      leadingIcon: ARROW,
      leadingIconDirectional: true,
      trailingIcon: ARROW,
      trailingIconDirectional: true,
    });
    expect(tfDec.leadingIcon?.classList.contains("mtrl-icon--directional")).toBe(true);
    expect(tfDec.trailingIcon?.classList.contains("mtrl-icon--directional")).toBe(true);

    // Interactive trailing icon button wraps glyph so the button target itself is not flipped
    const tfBtn = createTextField({
      label: "Send",
      trailingIcon: ARROW,
      trailingIconLabel: "Send",
      trailingIconDirectional: true,
    });
    expect(tfBtn.trailingIcon?.tagName).toBe("BUTTON");
    expect(tfBtn.trailingIcon?.classList.contains("mtrl-icon--directional")).toBe(false);
    expect(tfBtn.trailingIcon?.querySelector(".mtrl-icon--directional")).not.toBeNull();
  });
});
