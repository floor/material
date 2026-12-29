// test/elements/icon-button.test.ts
// <m-icon-button>: default rendering, visual and layout attributes (variant,
// size, shape, width), disabled, icon, selected-icon, toggle/selected state,
// value, aria-label, change event detail, and in-place <button> identity.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { defineIconButton, type IconButtonElement } from "../../src/elements/icon-button";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
const w = dom.window;
let restore: () => void;

const STAR_OUTLINE = '<svg data-icon="star-outline" viewBox="0 0 24 24"><path d="M12 2L15 9H22L16 14L18 21L12 17L6 21L8 14L2 9H9Z"/></svg>';
const STAR_FILLED = '<svg data-icon="star-filled" viewBox="0 0 24 24"><path d="M12 2L15 9H22L16 14L18 21L12 17L6 21L8 14L2 9H9Z"/></svg>';
const HEART_OUTLINE = '<svg data-icon="heart-outline" viewBox="0 0 24 24"><path d="M12 21L3 12A6 6 0 0 1 12 4A6 6 0 0 1 21 12Z"/></svg>';
const HEART_FILLED = '<svg data-icon="heart-filled" viewBox="0 0 24 24"><path d="M12 21L3 12A6 6 0 0 1 12 4A6 6 0 0 1 21 12Z"/></svg>';

beforeAll(() => {
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    SVGElement: w.SVGElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    FocusEvent: w.FocusEvent,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  registerStyles({ "icon-button": "", ripple: "" });
  defineIconButton();
});

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  restore();
  w.close();
});

const create = (attributes: Record<string, string> = {}): IconButtonElement => {
  const host = document.createElement("m-icon-button") as IconButtonElement;
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  document.body.append(host);
  return host;
};

const button = (host: IconButtonElement): HTMLButtonElement =>
  host.shadowRoot!.querySelector<HTMLButtonElement>("button")!;

const renderedIcon = (host: IconButtonElement): string | null =>
  button(host).querySelector("[data-icon]")?.getAttribute("data-icon") ?? null;

describe("<m-icon-button>", () => {
  test("renders default button state and connected host marker", () => {
    const host = create();
    const btn = button(host);

    expect(host.hasAttribute("data-mtrl-icon-button")).toBe(true);
    expect(btn.type).toBe("button");
    expect(btn.disabled).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--standard")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--round")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--xs")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--m")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--l")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--xl")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--narrow")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--wide")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--disabled")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--toggle")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--selected")).toBe(false);
    expect(btn.hasAttribute("aria-label")).toBe(false);
    expect(btn.hasAttribute("aria-pressed")).toBe(false);
    expect(host.selected).toBe(false);
  });

  test("variant applies on mount, updates in place, and restores standard on removal", () => {
    const host = create({ variant: "filled" });
    const btn = button(host);

    expect(btn.classList.contains("mtrl-icon-button--filled")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--standard")).toBe(false);

    for (const variant of ["tonal", "outlined", "standard"] as const) {
      host.setAttribute("variant", variant);
      expect(button(host)).toBe(btn);
      expect(btn.classList.contains(`mtrl-icon-button--${variant}`)).toBe(true);
      for (const other of ["filled", "tonal", "outlined", "standard"].filter((v) => v !== variant)) {
        expect(btn.classList.contains(`mtrl-icon-button--${other}`)).toBe(false);
      }
    }

    host.setAttribute("variant", "filled");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--filled")).toBe(true);

    host.removeAttribute("variant");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--standard")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--filled")).toBe(false);
  });

  test("size applies on mount, updates in place, and restores default s on removal", () => {
    const host = create({ size: "l" });
    const btn = button(host);

    expect(btn.classList.contains("mtrl-icon-button--l")).toBe(true);

    for (const size of ["xs", "m", "xl"] as const) {
      host.setAttribute("size", size);
      expect(button(host)).toBe(btn);
      expect(btn.classList.contains(`mtrl-icon-button--${size}`)).toBe(true);
      for (const other of ["xs", "s", "m", "l", "xl"].filter((s) => s !== size)) {
        expect(btn.classList.contains(`mtrl-icon-button--${other}`)).toBe(false);
      }
    }

    host.setAttribute("size", "s");
    expect(button(host)).toBe(btn);
    for (const s of ["xs", "s", "m", "l", "xl"]) {
      expect(btn.classList.contains(`mtrl-icon-button--${s}`)).toBe(false);
    }

    host.setAttribute("size", "xl");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--xl")).toBe(true);

    host.removeAttribute("size");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--xl")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--s")).toBe(false);
  });

  test("shape applies on mount, updates in place, and restores round on removal", () => {
    const host = create({ shape: "square" });
    const btn = button(host);

    expect(btn.classList.contains("mtrl-icon-button--square")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--round")).toBe(false);

    host.setAttribute("shape", "round");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--round")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--square")).toBe(false);

    host.setAttribute("shape", "square");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--square")).toBe(true);

    host.removeAttribute("shape");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--round")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--square")).toBe(false);
  });

  test("width applies on mount, updates in place, and restores default on removal", () => {
    const host = create({ width: "wide" });
    const btn = button(host);

    expect(btn.classList.contains("mtrl-icon-button--wide")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--narrow")).toBe(false);

    host.setAttribute("width", "narrow");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--narrow")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--wide")).toBe(false);

    host.setAttribute("width", "default");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--narrow")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--wide")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--default")).toBe(false);

    host.setAttribute("width", "wide");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--wide")).toBe(true);

    host.removeAttribute("width");
    expect(button(host)).toBe(btn);
    expect(btn.classList.contains("mtrl-icon-button--wide")).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--default")).toBe(false);
  });

  test("disabled toggles the inner button in place and blocks toggle clicks", () => {
    const host = create({ disabled: "", toggle: "", icon: STAR_OUTLINE, value: "fav" });
    const btn = button(host);
    const changes: unknown[] = [];
    host.addEventListener("change", (event) => changes.push((event as CustomEvent).detail));

    expect(host.disabled).toBe(true);
    expect(btn.disabled).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--disabled")).toBe(true);

    btn.click();
    expect(host.selected).toBe(false);
    expect(changes).toEqual([]);

    host.disabled = false;
    expect(button(host)).toBe(btn);
    expect(host.disabled).toBe(false);
    expect(btn.disabled).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--disabled")).toBe(false);

    btn.click();
    expect(host.selected).toBe(true);
    expect(changes).toEqual([{ selected: true, value: "fav" }]);

    host.setAttribute("disabled", "");
    expect(button(host)).toBe(btn);
    expect(btn.disabled).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--disabled")).toBe(true);

    host.removeAttribute("disabled");
    expect(button(host)).toBe(btn);
    expect(btn.disabled).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--disabled")).toBe(false);
  });

  test("icon renders on mount and updates in place", () => {
    const empty = create();
    expect(renderedIcon(empty)).toBeNull();

    const host = create({ icon: STAR_OUTLINE });
    const btn = button(host);

    expect(renderedIcon(host)).toBe("star-outline");

    host.setAttribute("icon", HEART_OUTLINE);
    expect(button(host)).toBe(btn);
    expect(renderedIcon(host)).toBe("heart-outline");

    host.setAttribute("icon", STAR_FILLED);
    expect(button(host)).toBe(btn);
    expect(renderedIcon(host)).toBe("star-filled");
  });

  test("aria-label sets, updates, and removes the accessible name in place", () => {
    const empty = create({ "aria-label": "" });
    expect(button(empty).hasAttribute("aria-label")).toBe(false);

    const host = create();
    const btn = button(host);
    expect(btn.hasAttribute("aria-label")).toBe(false);

    host.setAttribute("aria-label", "Favorite");
    expect(button(host)).toBe(btn);
    expect(btn.getAttribute("aria-label")).toBe("Favorite");

    host.setAttribute("aria-label", "Remove favorite");
    expect(button(host)).toBe(btn);
    expect(btn.getAttribute("aria-label")).toBe("Remove favorite");

    host.setAttribute("aria-label", "");
    expect(button(host)).toBe(btn);
    expect(btn.hasAttribute("aria-label")).toBe(false);

    host.setAttribute("aria-label", "Bookmark");
    expect(button(host)).toBe(btn);
    expect(btn.getAttribute("aria-label")).toBe("Bookmark");

    host.removeAttribute("aria-label");
    expect(button(host)).toBe(btn);
    expect(btn.hasAttribute("aria-label")).toBe(false);
  });

  test("value sets, updates, and clears the inner button value in place", () => {
    const host = create({ value: "favorite" });
    const btn = button(host);

    expect(host.value).toBe("favorite");
    expect(btn.value).toBe("favorite");

    host.setAttribute("value", "bookmark");
    expect(button(host)).toBe(btn);
    expect(host.value).toBe("bookmark");
    expect(btn.value).toBe("bookmark");

    host.removeAttribute("value");
    expect(button(host)).toBe(btn);
    expect(btn.value).toBe("");
  });

  test("non-toggle button ignores selection methods and emits no change on click", () => {
    const host = create({ icon: STAR_OUTLINE, value: "plain" });
    const btn = button(host);
    const changes: unknown[] = [];
    host.addEventListener("change", (event) => changes.push((event as CustomEvent).detail));

    expect(btn.classList.contains("mtrl-icon-button--toggle")).toBe(false);
    expect(btn.hasAttribute("aria-pressed")).toBe(false);

    host.select();
    host.toggleSelected();
    btn.click();

    expect(host.selected).toBe(false);
    expect(btn.classList.contains("mtrl-icon-button--selected")).toBe(false);
    expect(changes).toEqual([]);
  });

  test("toggle button updates selected-icon in place and swaps icons with selection", () => {
    const host = create({
      toggle: "",
      selected: "",
      icon: STAR_OUTLINE,
      "selected-icon": STAR_FILLED,
      "aria-label": "Star",
    });
    const btn = button(host);

    expect(btn.classList.contains("mtrl-icon-button--toggle")).toBe(true);
    expect(btn.classList.contains("mtrl-icon-button--selected")).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(host.selected).toBe(true);
    expect(renderedIcon(host)).toBe("star-filled");

    host.setAttribute("selected-icon", HEART_FILLED);
    expect(button(host)).toBe(btn);
    expect(renderedIcon(host)).toBe("heart-filled");

    host.deselect();
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(false);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(renderedIcon(host)).toBe("star-outline");

    host.select();
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(renderedIcon(host)).toBe("heart-filled");

    host.removeAttribute("selected-icon");
    expect(button(host)).toBe(btn);
    expect(renderedIcon(host)).toBe("star-outline");
  });

  test("selected attribute moves live state until user or script dirties it", () => {
    const host = create({
      toggle: "",
      icon: STAR_OUTLINE,
      "selected-icon": STAR_FILLED,
      value: "star",
    });
    const btn = button(host);
    const changes: unknown[] = [];
    host.addEventListener("change", (event) => changes.push((event as CustomEvent).detail));

    expect(host.selected).toBe(false);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    // Clean state: attribute changes move live state in place and silently.
    host.setAttribute("selected", "");
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(renderedIcon(host)).toBe("star-filled");
    expect(changes).toEqual([]);

    host.removeAttribute("selected");
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(false);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(renderedIcon(host)).toBe("star-outline");
    expect(changes).toEqual([]);

    // User click toggles, marks the element dirty, and dispatches change.
    btn.click();
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.classList.contains("mtrl-icon-button--selected")).toBe(true);
    expect(renderedIcon(host)).toBe("star-filled");
    expect(changes).toEqual([{ selected: true, value: "star" }]);

    // Once dirty, default attribute changes no longer override live state.
    host.setAttribute("selected", "");
    host.removeAttribute("selected");
    expect(host.selected).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    // Second click toggles back off and emits updated detail.
    host.setAttribute("value", "pinned");
    btn.click();
    expect(host.selected).toBe(false);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.classList.contains("mtrl-icon-button--selected")).toBe(false);
    expect(renderedIcon(host)).toBe("star-outline");
    expect(changes).toEqual([
      { selected: true, value: "star" },
      { selected: false, value: "pinned" },
    ]);

    // Programmatic property and method updates remain silent and in place.
    host.selected = true;
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    host.toggleSelected();
    expect(button(host)).toBe(btn);
    expect(host.selected).toBe(false);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    host.select();
    expect(host.selected).toBe(true);

    host.deselect();
    expect(host.selected).toBe(false);
    expect(changes).toHaveLength(2);
  });

  test("in-place attribute updates preserve focus on the inner button", () => {
    const host = create({
      toggle: "",
      variant: "standard",
      size: "s",
      shape: "round",
      width: "default",
      icon: STAR_OUTLINE,
      "selected-icon": STAR_FILLED,
      value: "one",
      "aria-label": "Star",
    });
    const btn = button(host);
    btn.focus();
    expect(host.shadowRoot!.activeElement).toBe(btn);

    host.setAttribute("variant", "filled");
    host.setAttribute("size", "m");
    host.setAttribute("shape", "square");
    host.setAttribute("width", "wide");
    host.setAttribute("icon", HEART_OUTLINE);
    host.setAttribute("selected-icon", HEART_FILLED);
    host.setAttribute("selected", "");
    host.setAttribute("value", "two");
    host.setAttribute("aria-label", "Heart");

    expect(button(host)).toBe(btn);
    expect(host.shadowRoot!.activeElement).toBe(btn);
  });

  test("removeAttribute icon removes the rendered icon", () => {
    const host = create({ icon: STAR_OUTLINE });
    host.removeAttribute("icon");
    expect(renderedIcon(host)).toBeNull();
  });

  test("an empty icon attribute removes the rendered icon", () => {
    const host = create({ icon: STAR_OUTLINE });
    host.setAttribute("icon", "");
    expect(renderedIcon(host)).toBeNull();
  });

  test("an icon can be added again after removal", () => {
    const host = create({ icon: STAR_OUTLINE });
    host.removeAttribute("icon");
    host.setAttribute("icon", HEART_OUTLINE);
    expect(renderedIcon(host)).toBe("heart-outline");
  });

  test("selected toggle keeps its selected icon", () => {
    const host = create({
      toggle: "",
      selected: "",
      icon: STAR_OUTLINE,
      "selected-icon": STAR_FILLED,
      "aria-label": "Star",
    });
    host.removeAttribute("icon");
    expect(button(host).querySelector("[class*='__icon']")?.innerHTML).toContain("star-filled");
    host.setAttribute("icon", "");
    expect(button(host).querySelector("[class*='__icon']")?.innerHTML).toContain("star-filled");
  });
});
