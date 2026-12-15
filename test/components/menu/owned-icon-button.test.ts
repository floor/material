import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import "../../setup";
import createMenu from "../../../src/components/menu";

const MORE_ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>';

describe("Menu owned icon-button opener (#1135)", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.append(mount);
  });

  afterEach(() => {
    mount.remove();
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
});
