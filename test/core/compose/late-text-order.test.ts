import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import createButton from "../../../src/components/button";
import createExtendedFab from "../../../src/components/extended-fab";
import { withText } from "../../../src/core/compose/features/text";
import { withRipple } from "../../../src/core/compose/features/ripple";
import type { ElementComponent } from "../../../src/core/compose/component";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
});

afterEach(() => {
  dom.window.document.body.replaceChildren();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const ICON = '<svg data-test-icon viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
const NEXT_ICON = '<svg data-next-icon viewBox="0 0 24 24"><rect width="12" height="12"/></svg>';

const childRoles = (el: HTMLElement): string[] =>
  Array.from(el.children).map((child) => {
    const classes = Array.from(child.classList);
    if (classes.some((c) => c.endsWith("__icon--end"))) return "icon:end";
    if (classes.some((c) => c.endsWith("__icon--start"))) return "icon:start";
    if (classes.some((c) => c.endsWith("__icon"))) return "icon";
    if (classes.some((c) => c.endsWith("__text"))) return "text";
    if (classes.includes("mtrl-ripple")) return "ripple";
    return child.localName;
  });

describe("factory late setText ordering matches eager construction", () => {
  for (const mode of ["none", "start", "end"] as const) {
    for (const ripple of [true, false]) {
      test(`button: icon=${mode}, ripple=${ripple}`, () => {
        const base = {
          ripple,
          ...(mode === "none" ? {} : { icon: ICON, iconPosition: mode }),
        };
        const eager = createButton({ ...base, text: "Save" });
        const late = createButton(base);
        late.setText("Save");

        expect(childRoles(late.element)).toEqual(childRoles(eager.element));
        expect(Array.from(late.element.classList).sort()).toEqual(
          Array.from(eager.element.classList).sort(),
        );
      });

      test(`extended-fab: icon=${mode}, ripple=${ripple}`, () => {
        const base = {
          ripple,
          ...(mode === "none" ? {} : { icon: ICON, iconPosition: mode }),
        };
        const eager = createExtendedFab({ ...base, text: "Create" });
        const late = createExtendedFab(base);
        late.setText("Create");

        expect(childRoles(late.element)).toEqual(childRoles(eager.element));
        expect(Array.from(late.element.classList).sort()).toEqual(
          Array.from(eager.element.classList).sort(),
        );
      });
    }
  }

  test("extended-fab: stale beforeElement after removing end icon does not throw and keeps ripple last", () => {
    const fab = createExtendedFab({ icon: ICON, iconPosition: "end", ripple: true });
    fab.icon.getElement()!.remove();

    expect(() => fab.setText("Create")).not.toThrow();
    expect(childRoles(fab.element)).toEqual(["text", "ripple"]);
  });

  test("extended-fab: stale beforeElement after replacing end icon places text before the live end icon and ripple", () => {
    const fab = createExtendedFab({ icon: ICON, iconPosition: "end", ripple: true });
    fab.icon.getElement()!.remove();
    fab.setIcon(NEXT_ICON);

    expect(() => fab.setText("Create")).not.toThrow();
    expect(childRoles(fab.element)).toEqual(["text", "icon:end", "ripple"]);
  });
});

describe("button mtrl-button--icon symmetry", () => {
  test("icon-only button gains mtrl-button--icon on late setText and button.text.setText", () => {
    const eager = createButton({ icon: ICON, text: "Save" });
    expect(eager.element.classList.contains("mtrl-button--icon")).toBe(true);

    const viaButton = createButton({ icon: ICON });
    expect(viaButton.element.classList.contains("mtrl-button--icon")).toBe(false);
    viaButton.setText("Save");
    expect(viaButton.element.classList.contains("mtrl-button--icon")).toBe(true);

    const viaManager = createButton({ icon: ICON });
    const slot = document.createElement("slot");
    slot.textContent = "Save";
    (viaManager.text as unknown as { setText(t: string | Node): unknown }).setText(slot);
    expect(viaManager.element.classList.contains("mtrl-button--icon")).toBe(true);
  });

  test("textless button does not gain mtrl-button--icon from setIcon alone, and gains it when text arrives", () => {
    const button = createButton({});
    button.setIcon(ICON);
    expect(button.element.classList.contains("mtrl-button--icon")).toBe(false);
    button.setText("Save");
    expect(button.element.classList.contains("mtrl-button--icon")).toBe(true);
    button.setIcon("");
    expect(button.element.classList.contains("mtrl-button--icon")).toBe(false);
  });
});

describe("custom prefix with library ripple token", () => {
  test("withText({ prefix: 'brand' }) inserts late text before .mtrl-ripple, matching eager order", () => {
    const make = (eager: boolean) => {
      const element = document.createElement("button");
      const base = {
        element,
        componentName: "button",
        getClass: (n: string) => `brand-${n}`,
      } as unknown as ElementComponent;
      const withT = withText({
        prefix: "brand",
        componentName: "button",
        ...(eager ? { text: "Save" } : {}),
      })(base);
      const withR = withRipple({ ripple: true })(withT);
      if (!eager) withR.text.setText("Save");
      return Array.from(element.children).map((c) => c.className);
    };
    expect(make(false)).toEqual(make(true));
    expect(make(false)).toEqual(["brand-button__text", "mtrl-ripple"]);
  });
});
