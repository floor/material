import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { clearGlobalDefaults, setGlobalDefaults } from "../../src/core/config/global";
import { createElementClass } from "../../src/elements/define";
import { snackbarElement, type SnackbarElement } from "../../src/elements/snackbar";
import { registerStyles } from "../../src/elements/styles";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

let tag: string;

const createSnackbarElement = (attrs: Record<string, string>): SnackbarElement => {
  const host = document.createElement(tag) as SnackbarElement;
  for (const [name, value] of Object.entries(attrs)) host.setAttribute(name, value);
  document.body.append(host);
  return host;
};

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  // JSDOM exposes attachInternals without implementing setFormValue.
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  registerStyles({ ripple: "", progress: "", button: "", "icon-button": "", snackbar: "" });
  tag = "test-snackbar";
  dom.window.customElements.define(tag, createElementClass(snackbarElement.spec));
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
  dom.window.close();
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

// The element class runs in a browser (scripts/check-elements.ts, where F8
// reaches the shadow root's action and focus-shortcut="false" turns it off);
// what is tested here is the spec: the attribute maps onto the config key the
// factory reads, and the focus event is re-dispatched without a payload.
describe("<m-snackbar> focus shortcut", () => {
  test("focus-shortcut is read into focusShortcut", () => {
    expect(snackbarElement.spec.attributes["focus-shortcut"]).toEqual({ type: "string", config: "focusShortcut" });
  });

  test("the focus event is re-dispatched with no detail", () => {
    expect(snackbarElement.spec.events.focus.detail({} as never)).toBeNull();
  });
});

describe("<m-snackbar> duration attribute (#2407)", () => {
  test.each([["long", 10000], ["", 4000]] as const)("removing duration with app default %p", (duration, expected) => {
    setGlobalDefaults({ snackbar: { duration } } as Parameters<typeof setGlobalDefaults>[0]);
    try {
      const attrs = { message: "Archived", action: "Undo" };
      const fresh = createSnackbarElement(attrs);
      const live = createSnackbarElement({ ...attrs, duration: "2000" });
      const component = live.component!;
      live.removeAttribute("duration");
      expect(live.component).toBe(component);
      expect([fresh.component!.getDuration(), component.getDuration()]).toEqual([expected, expected]);
    } finally {
      clearGlobalDefaults();
    }
  });

  test("an actionable snackbar returns to its indefinite default when duration is removed", () => {
    const host = createSnackbarElement({ message: "Archived", action: "Undo" });
    const surface = host.shadowRoot!.querySelector('[role="status"]');
    expect(surface).not.toBeNull();
    expect(host.component?.getDuration()).toBe(0);

    host.setAttribute("duration", "long");
    expect(host.component?.getDuration()).toBe(10000);

    host.setAttribute("duration", "short");
    expect(host.component?.getDuration()).toBe(4000);

    host.setAttribute("duration", "1500");
    expect(host.component?.getDuration()).toBe(1500);

    host.removeAttribute("duration");
    expect(host.component?.getDuration()).toBe(0);

    host.setAttribute("duration", "");
    expect(host.component?.getDuration()).toBe(0);
    expect(host.shadowRoot!.querySelector('[role="status"]')).toBe(surface);
  });

  test("a plain snackbar returns to the short default when duration is removed", () => {
    const host = createSnackbarElement({ message: "Archived" });
    const surface = host.shadowRoot!.querySelector('[role="status"]');
    expect(surface).not.toBeNull();
    expect(host.component?.getDuration()).toBe(4000);

    host.setAttribute("duration", "long");
    expect(host.component?.getDuration()).toBe(10000);

    host.removeAttribute("duration");
    expect(host.component?.getDuration()).toBe(4000);

    host.setAttribute("duration", "2000");
    expect(host.component?.getDuration()).toBe(2000);

    host.setAttribute("duration", "");
    expect(host.component?.getDuration()).toBe(4000);
    expect(host.shadowRoot!.querySelector('[role="status"]')).toBe(surface);
  });
});

describe("<m-snackbar> empty duration (#2634)", () => {
  test.each([
    [undefined, true, 0],
    [undefined, false, 4000],
    ["long", true, 10000],
    ["long", false, 10000],
    ["short", true, 4000],
    ["", true, 4000],
    ["1500", false, 4000],
    [1500, true, 1500],
  ] as const)("app default %p, action %p", (duration, actionable, expected) => {
    if (duration !== undefined) setGlobalDefaults({ snackbar: { duration } } as Parameters<typeof setGlobalDefaults>[0]);
    try {
      const attrs = { message: "Archived", ...(actionable ? { action: "Undo" } : {}) };
      const fresh = createSnackbarElement({ ...attrs, duration: "" });
      const live = createSnackbarElement({ ...attrs, duration: "2000" });
      const component = live.component!;
      live.setAttribute("duration", "");
      expect(live.component).toBe(component);
      expect([fresh.component!.getDuration(), component.getDuration()]).toEqual([expected, expected]);
    } finally {
      clearGlobalDefaults();
    }
  });
});
