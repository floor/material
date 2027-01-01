// test/core/compose/features/icon.test.ts
//
// withIcon's start-position placement looks the component's label up by a
// class name built from the configured componentName. A componentName is
// data, not selector syntax: one containing a quote or a backslash made the
// interpolated `[class*=...]` selector throw, so the icon never landed at
// all. The lookup compares the literal class token instead, which no name
// can break and which still reaches names carrying a dot or a colon.
import { describe, test, expect, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotIcon } from "../../../../src/core/icons/input";
import { withIcon } from "../../../../src/core/compose/features/icon";
import type { IconComponent, IconManager } from "../../../../src/core/compose/features/icon";
import type { ElementComponent } from "../../../../src/core/compose/component";
import { PREFIX } from "../../../../src/core/config";
import { createButton, createExtendedFab, createFab, createIconButton, createSlider, setIcons, getIcon } from "../../../../src";
import "../../../setup"; // Import the jsdom setup

const componentWithLabel = (name: string): { element: HTMLElement; label: HTMLElement } => {
  const element = document.createElement("div");
  const label = document.createElement("span");
  label.className = `${PREFIX}-${name}__label`;
  element.appendChild(label);
  return { element, label };
};

describe("withIcon", () => {
  test.each(["template", "DOMParser", "second realm"])("copies an SVG from %s at each call", origin => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
    const template = document.createElement("template");
    template.innerHTML = markup;
    const foreign = origin === "second realm" ? new JSDOM(markup) : undefined;
    const source = origin === "template" ? template.content.firstElementChild
      : foreign ? foreign.window.document.querySelector("svg")
      : new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
    if (!source) throw new Error("Missing SVG");
    // getIcon reads the rendered HTML, which expands XML self-closing tags.
    const rendered = () => {
      const expected = document.createElement("template");
      expected.innerHTML = source.outerHTML;
      return expected.innerHTML;
    };
    const initial = rendered();
    const button = createButton({ ariaLabel: "Search", icon: source });
    try {
      expect(button.getIcon()).toBe(initial);
      source.setAttribute("data-version", "2");
      const replacement = rendered();
      button.setIcon(source);
      source.setAttribute("data-version", "3");
      const registered = source.outerHTML;
      setIcons({ close: source });
      source.removeAttribute("data-version");
      expect(button.getIcon()).toBe(replacement);
      expect(getIcon("close", "")).toBe(registered);
    } finally {
      button.destroy();
      setIcons({ close: null });
      foreign?.window.close();
    }
  });

  test("preserves values without an element node type and values that throw on access", () => {
    const plain = { outerHTML: "<svg></svg>" };
    const unreadable = { nodeType: 1, get outerHTML() { throw new Error("Unavailable"); } };
    expect(snapshotIcon(plain)).toBe(plain);
    expect(snapshotIcon(unreadable)).toBe(unreadable);
  });

  test("the five factories copy attached artwork without taking its ownership", () => {
    const source = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    source.setAttribute("viewBox", "0 0 24 24");
    document.body.append(source);
    let clicks = 0;
    source.addEventListener("click", () => clicks++);
    const first = source.outerHTML;
    const config = { ariaLabel: "Search", text: "Search", icon: source };
    const controls = [createButton(config), createExtendedFab(config), createFab(config),
      createIconButton(config), createSlider(config)];
    try {
      const copies = controls.map(control => control.element.querySelector("svg"));
      expect(new Set(copies).size).toBe(5);
      for (const copy of copies) {
        expect(copy).not.toBe(source);
        expect(copy?.outerHTML).toBe(first);
      }
      expect(source.parentNode).toBe(document.body);
      source.dispatchEvent(new Event("click"));
      expect(clicks).toBe(1);
      source.setAttribute("data-version", "2");
      for (const control of controls) {
        expect(control.getIcon()).toBe(first);
        expect(control.setIcon(source)).toBe(control);
        expect(control.getIcon()).toBe(source.outerHTML);
      }
      setIcons({ close: source });
      expect(getIcon("close", "")).toBe(source.outerHTML);
      source.removeAttribute("data-version");
      expect(getIcon("close", "")).toContain('data-version="2"');
    } finally {
      setIcons({ close: null });
      controls.forEach(control => control.destroy());
      source.remove();
    }
  });

  test("a toggle caches ordinary artwork once, including replacements while selected", () => {
    const source = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const selectedIcon = "<i>Selected</i>";
    const config = { ariaLabel: "Favourite", toggle: true, icon: source, selectedIcon };
    const button = createIconButton(config);
    try {
      expect(config.icon).toBe(source);
      const initial = source.outerHTML;
      source.setAttribute("data-version", "2");
      button.select();
      expect(button.getIcon()).toBe(selectedIcon);
      button.deselect();
      expect(button.getIcon()).toBe(initial);
      button.select();
      button.icon.setIcon(source);
      const replacement = source.outerHTML;
      source.setAttribute("data-version", "3");
      expect(button.getIcon()).toBe(selectedIcon);
      button.deselect();
      expect(button.getIcon()).toBe(replacement);
      expect(button.getSelectedIcon()).toBe(selectedIcon);
    } finally { button.destroy(); }
  });

  beforeEach(() => {
    document.body.innerHTML = "";
  });

  test("sets the icon after the label for a plain componentName", () => {
    const { element, label } = componentWithLabel("card");
    const enhanced = withIcon({ componentName: "card" })({ element } as ElementComponent);
    enhanced.icon.setIcon("<i>♥</i>");
    expect(element.firstElementChild).toBe(label);
    expect(label.nextElementSibling?.classList.contains(`${PREFIX}-icon`)).toBe(true);
  });

  // Each of these names is a valid thing to call a component. A quote or a
  // backslash broke the interpolated selector outright; a dot and a colon
  // ride on substring matching and must keep resolving under token matching.
  for (const name of ['a"b', "a\\b", "a.b", "a:b"]) {
    test(`sets the icon after the label for componentName ${JSON.stringify(name)}`, () => {
      const { element, label } = componentWithLabel(name);
      const enhanced = withIcon({ componentName: name })({ element } as ElementComponent);
      enhanced.icon.setIcon("<i>♥</i>");
      expect(element.firstElementChild).toBe(label);
      expect(label.nextElementSibling?.classList.contains(`${PREFIX}-icon`)).toBe(true);
    });
  }

  test("sets the icon as the first child when there is no label", () => {
    const element: HTMLElement = document.createElement("div");
    element.appendChild(document.createElement("b"));
    const enhanced = withIcon({ componentName: "card" })({ element } as ElementComponent);
    enhanced.icon.setIcon("<i>♥</i>");
    expect(element.firstElementChild?.classList.contains(`${PREFIX}-icon`)).toBe(true);
  });

  test("removeIcon takes the element out, and the next setIcon builds it again as configured", () => {
    const element: HTMLElement = document.createElement("div");
    const other = element.appendChild(document.createElement("b"));
    const enhanced = withIcon({ componentName: "card", iconPosition: "end", iconSize: "lg", icon: "<i>a</i>" })(
      { element } as ElementComponent,
    );
    const classes = (): string[] => [...(enhanced.icon.getElement()?.classList ?? [])].sort();
    const configured = [`${PREFIX}-card__icon`, `${PREFIX}-card__icon--end`, `${PREFIX}-icon`, `${PREFIX}-icon--lg`];
    expect(classes()).toEqual(configured);
    const first = enhanced.icon.getElement();

    expect(enhanced.icon.removeIcon()).toBe(enhanced.icon);
    expect(first?.isConnected).toBe(false);
    expect(first?.parentNode).toBeNull();
    expect(enhanced.icon.getElement()).toBeNull();
    expect(enhanced.icon.getIcon()).toBe("");
    expect([...element.children]).toEqual([other]);
    // Removing what is not there is nothing.
    enhanced.icon.removeIcon();
    expect([...element.children]).toEqual([other]);

    enhanced.icon.setIcon("<i>b</i>");
    expect(enhanced.icon.getElement()).not.toBe(first);
    expect(classes()).toEqual(configured);
    expect(enhanced.icon.getIcon()).toBe("<i>b</i>");
    // The end position: after what the element already holds.
    expect(element.lastElementChild).toBe(enhanced.icon.getElement());
  });

  test("an empty setIcon still changes nothing: removal is removeIcon's", () => {
    const element: HTMLElement = document.createElement("div");
    const enhanced = withIcon({ componentName: "card", icon: "<i>a</i>" })({ element } as ElementComponent);
    enhanced.icon.setIcon("");
    expect(enhanced.icon.getIcon()).toBe("<i>a</i>");
    expect(enhanced.icon.getElement()?.parentNode).toBe(element);
  });
});

// Where the icon goes when it is created, and what the manager makes of an
// element the page took away. Each case is run on the code before the change
// that routed the button through the manager: only the case that threw may
// behave differently.
describe("withIcon, the icon's place and an element removed from outside", () => {
  const ICON = "<i>a</i>";
  const isIcon = (node: Element | null | undefined): boolean => !!node?.classList.contains(`${PREFIX}-icon`);

  test("a label nested in another child, with a sibling after it: the icon goes first, and nothing throws", () => {
    const element: HTMLElement = document.createElement("div");
    const holder = element.appendChild(document.createElement("span"));
    const label = holder.appendChild(document.createElement("span"));
    label.className = `${PREFIX}-card__label`;
    holder.appendChild(document.createElement("b"));
    const enhanced = withIcon({ componentName: "card" })({ element } as ElementComponent);
    expect(() => enhanced.icon.setIcon(ICON)).not.toThrow();
    expect(isIcon(element.firstElementChild)).toBe(true);
    expect(element.children.length).toBe(2);
  });

  test("a label nested in another child, last in it: the icon is appended, as before", () => {
    const element: HTMLElement = document.createElement("div");
    const holder = element.appendChild(document.createElement("span"));
    holder.appendChild(document.createElement("span")).className = `${PREFIX}-card__label`;
    const enhanced = withIcon({ componentName: "card" })({ element } as ElementComponent);
    enhanced.icon.setIcon(ICON);
    expect(isIcon(element.lastElementChild)).toBe(true);
    expect(element.firstElementChild).toBe(holder);
  });

  test("a label that is a child, with a sibling after it: the icon goes between them, as before", () => {
    const { element, label } = componentWithLabel("card");
    const after = element.appendChild(document.createElement("b"));
    const enhanced = withIcon({ componentName: "card" })({ element } as ElementComponent);
    enhanced.icon.setIcon(ICON);
    expect(isIcon(label.nextElementSibling)).toBe(true);
    expect(element.lastElementChild).toBe(after);
  });

  test("an icon element the page removed is built again by the next setIcon, in the component", () => {
    const element: HTMLElement = document.createElement("div");
    element.appendChild(document.createElement("b"));
    const enhanced = withIcon({ componentName: "card", icon: ICON })({ element } as ElementComponent);
    const first = enhanced.icon.getElement()!;
    first.remove();
    enhanced.icon.setIcon("<i>b</i>");
    const current = enhanced.icon.getElement()!;
    expect(current.parentNode).toBe(element);
    expect(current.innerHTML).toBe("<i>b</i>");
    expect(element.querySelectorAll(`.${PREFIX}-icon`).length).toBe(1);
    expect(isIcon(element.firstElementChild)).toBe(true);
  });

  test("an empty write forgets a removed icon but leaves an attached one alone", () => {
    const element: HTMLElement = document.createElement("div");
    const enhanced = withIcon({ componentName: "card", icon: ICON })({ element } as ElementComponent);
    const first = enhanced.icon.getElement()!;
    enhanced.icon.setIcon("");
    expect(enhanced.icon.getElement()).toBe(first);
    first.remove();
    enhanced.icon.setIcon("");
    expect(enhanced.icon.getElement()).toBeNull();
    expect(enhanced.icon.getIcon()).toBe("");
  });

  test("an icon element that is still in the component is updated in place", () => {
    const element: HTMLElement = document.createElement("div");
    const enhanced = withIcon({ componentName: "card", icon: ICON })({ element } as ElementComponent);
    const first = enhanced.icon.getElement()!;
    enhanced.icon.setIcon("<i>b</i>");
    expect(enhanced.icon.getElement()).toBe(first);
    expect(first.innerHTML).toBe("<i>b</i>");
  });
});

// The public contract: a manager a consumer wrote with the three methods
// IconManager always had still type-checks where an IconManager is asked for.
// The removal is on the manager withIcon builds, under a type of its own.
describe("the icon manager's types", () => {
  test("a manager with setIcon, getIcon and getElement is an IconManager, and a component's icon", () => {
    const own: IconManager = {
      setIcon: () => own,
      getIcon: () => "",
      getElement: () => null,
    };
    const icon: IconComponent["icon"] = own;
    expect(icon.getIcon()).toBe("");
    expect("removeIcon" in own).toBe(false);
  });

  test("the manager withIcon builds can remove its element", () => {
    const element: HTMLElement = document.createElement("div");
    const enhanced = withIcon({ componentName: "card", icon: "<i>a</i>" })({ element } as ElementComponent);
    expect(enhanced.icon.removeIcon().getElement()).toBeNull();
    expect(element.childElementCount).toBe(0);
  });
});
