import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import "../../setup";
import { installGlobals } from "../../dom-globals";
import createMenu from "../../../src/components/menu";

const MORE_ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>';

describe("Menu owned icon-button opener (#1135)", () => {
  let mount: HTMLElement;
  let restoreGlobals: () => void;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.append(mount);
    const view = mount.ownerDocument.defaultView!;
    restoreGlobals = installGlobals({ getComputedStyle: view.getComputedStyle.bind(view) });
  });

  afterEach(() => {
    mount.remove();
    restoreGlobals();
  });

  test("mounts owned button into mount, wires ARIA, and cleans up on destroy", () => {
    const menu = createMenu({
      opener: {
        kind: "icon-button",
        mount,
        icon: MORE_ICON,
        label: "More actions",
      },
      items: [{ id: "edit", text: "Edit" }],
    });

    const btn = mount.querySelector("button");
    expect(btn).not.toBeNull();
    expect(btn?.getAttribute("type")).toBe("button");
    expect(btn?.getAttribute("aria-label")).toBe("More actions");
    expect(btn?.getAttribute("aria-haspopup")).toBe("true");
    expect(btn?.getAttribute("aria-expanded")).toBe("false");
    expect(btn?.getAttribute("aria-controls")).toBe(menu.element.id);
    expect(btn?.classList.contains("mtrl-menu__opener--icon-button")).toBe(true);
    expect(btn?.classList.contains("mtrl-menu__opener--standard")).toBe(true);
    expect(btn?.classList.contains("mtrl-menu__opener--selected")).toBe(false);
    expect(btn?.querySelector("svg")).not.toBeNull();

    menu.destroy();
    expect(mount.querySelector("button")).toBeNull();
  });

  test("applies vibrant and selected classes and keeps icon intact across open/close/select", () => {
    const menu = createMenu({
      opener: {
        kind: "icon-button",
        mount,
        icon: MORE_ICON,
        label: "Vibrant actions",
        selected: true,
      },
      color: "vibrant",
      items: [
        { id: "a", text: "Alpha" },
        { id: "b", text: "Beta" },
      ],
    });

    const btn = mount.querySelector("button")!;
    expect(btn.classList.contains("mtrl-menu__opener--vibrant")).toBe(true);
    expect(btn.classList.contains("mtrl-menu__opener--selected")).toBe(true);

    btn.click();
    expect(menu.isOpen()).toBe(true);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.classList.contains("mtrl-menu__opener--active")).toBe(true);
    expect(btn.querySelector("svg")).not.toBeNull();

    menu.setSelected("a");
    expect(btn.classList.contains("mtrl-menu__opener--selected")).toBe(true);
    expect(btn.querySelector("svg")).not.toBeNull();

    menu.close(undefined, false, true);
    expect(menu.isOpen()).toBe(false);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.classList.contains("mtrl-menu__opener--active")).toBe(false);
    expect(btn.querySelector("svg")).not.toBeNull();

    menu.destroy();
  });

  test("unselected opener does not gain selected class when a menu item is selected", () => {
    const menu = createMenu({
      opener: {
        kind: "icon-button",
        mount,
        icon: MORE_ICON,
        label: "Actions",
        selected: false,
      },
      items: [{ id: "a", text: "Alpha" }],
    });

    const btn = mount.querySelector("button")!;
    menu.setSelected("a");
    expect(btn.classList.contains("mtrl-menu__opener--selected")).toBe(false);
    menu.destroy();
  });

  test("disabled owned button cannot open the menu by pointer or keyboard", () => {
    const menu = createMenu({
      opener: {
        kind: "icon-button",
        mount,
        icon: MORE_ICON,
        label: "Disabled actions",
        disabled: true,
      },
      items: [{ id: "a", text: "Alpha" }],
    });

    const btn = mount.querySelector("button")!;
    expect(btn.disabled).toBe(true);

    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(menu.isOpen()).toBe(false);

    btn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(menu.isOpen()).toBe(false);

    menu.destroy();
  });

  test("requires a non-empty accessible label", () => {
    expect(() =>
      createMenu({
        opener: {
          kind: "icon-button",
          mount,
          icon: MORE_ICON,
          label: "   ",
        },
        items: [{ id: "a", text: "Alpha" }],
      }),
    ).toThrow(/accessible label/i);
  });

  test("preserves external anchor click and keyboard activation even with aria-disabled and href", () => {
    window.location.hash = "";
    const link = document.createElement("a");
    link.href = "#should-not-navigate";
    link.setAttribute("aria-disabled", "true");
    link.textContent = "External link";
    mount.append(link);

    const menu = createMenu({
      opener: link,
      items: [{ id: "a", text: "Alpha" }],
    });

    const clickEv = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(clickEv);
    expect(clickEv.defaultPrevented).toBe(true);
    expect(menu.isOpen()).toBe(true);
    expect(window.location.hash).toBe("");

    menu.close(undefined, false, true);
    const keyEv = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    link.dispatchEvent(keyEv);
    expect(keyEv.defaultPrevented).toBe(true);
    expect(menu.isOpen()).toBe(true);

    menu.destroy();
  });

  test("replacing owned opener while open syncs expanded state and active class", () => {
    const secondMount = document.createElement("div");
    document.body.append(secondMount);
    try {
      const menu = createMenu({
        opener: { kind: "icon-button", mount, icon: MORE_ICON, label: "Old" },
        items: [{ id: "a", text: "Alpha" }],
      });
      menu.open(undefined, "mouse");
      expect(menu.isOpen()).toBe(true);

      menu.setOpener({ kind: "icon-button", mount: secondMount, icon: MORE_ICON, label: "New" });
      expect(mount.querySelector("button")).toBeNull();
      const newBtn = secondMount.querySelector("button");
      expect(newBtn).not.toBeNull();
      expect(newBtn?.getAttribute("aria-expanded")).toBe("true");
      expect(newBtn?.classList.contains("mtrl-menu__opener--active")).toBe(true);
      menu.destroy();
    } finally {
      secondMount.remove();
    }
  });

  test("setOpener after destroy never mounts an orphan button", () => {
    const secondMount = document.createElement("div");
    document.body.append(secondMount);
    try {
      const menu = createMenu({
        opener: { kind: "icon-button", mount, icon: MORE_ICON, label: "Old" },
        items: [{ id: "a", text: "Alpha" }],
      });
      menu.destroy();
      menu.setOpener({ kind: "icon-button", mount: secondMount, icon: MORE_ICON, label: "Orphan" });
      expect(secondMount.querySelector("button")).toBeNull();
    } finally {
      secondMount.remove();
    }
  });
});
