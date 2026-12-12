// test/components/sheet-nested-escape.test.ts
//
// Escape closes the top sheet only. A sheet opened from inside another sheet
// is above it: the key press closes the child, and the parent stays open. A
// standard sheet closes on Escape from its own content, through a document
// listener; it must not take the key press of a modal sheet nested in it.

import { installGlobals } from "../dom-globals";
import { describe, test, expect, afterAll, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import createBottomSheet from "../../src/components/bottom-sheet";
import createSideSheet from "../../src/components/side-sheet";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const globals: Record<string, unknown> = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLDialogElement: dom.window.HTMLDialogElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  FocusEvent: dom.window.FocusEvent,
  CustomEvent: dom.window.CustomEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
};

const proto = dom.window.HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const installDialog = (): void => {
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
};

/** Escape as a key press from `target`, bubbling as the browser delivers it. */
const pressEscape = (target: EventTarget = document.body): KeyboardEvent => {
  const event = new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
};

interface Sheet {
  element: HTMLElement;
  open: () => unknown;
  close: () => unknown;
  isOpen: () => boolean;
  destroy: () => void;
}

let restoreDOM: (() => void) | undefined;
afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  installDialog();
});
afterEach(() => {
  try {
    delete proto.showModal;
    delete proto.close;
    document.body.replaceChildren();
  } finally {
    restoreDOM?.();
  }
});

const sheetKinds: Array<[string, (options: { variant: "standard" | "modal"; closeOnEscape?: boolean }) => Sheet]> = [
  ["bottom sheet", (options) => createBottomSheet({ title: "Share", ...options }) as unknown as Sheet],
  ["side sheet", (options) => createSideSheet({ title: "Share", ...options }) as unknown as Sheet],
];

for (const [name, create] of sheetKinds) {
  describe(`${name}: Escape from a modal sheet nested in a standard sheet`, () => {
    test("closes the child only; the parent stays open", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "modal" });
      parent.element.append(child.element);
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([true, false]);
      child.destroy();
      parent.destroy();
    });

    test("a second Escape closes the sheet below", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "modal" });
      parent.element.append(child.element);
      child.open();
      pressEscape(child.element);
      pressEscape(parent.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([false, false]);
      child.destroy();
      parent.destroy();
    });

    test("a child with close-on-Escape off stays open, and so does the parent", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "modal", closeOnEscape: false });
      parent.element.append(child.element);
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([true, true]);
      child.destroy();
      parent.destroy();
    });

    test("a child closed before the key press does not keep the parent open", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "modal" });
      parent.element.append(child.element);
      child.open();
      child.close();
      pressEscape(parent.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([false, false]);
      child.destroy();
      parent.destroy();
    });
  });

  describe(`${name}: Escape from a standard sheet nested in a standard sheet`, () => {
    test("closes the child only; a second Escape closes the parent", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "standard" });
      parent.element.append(child.element);
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([true, false]);
      pressEscape(parent.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([false, false]);
      child.destroy();
      parent.destroy();
    });

    test("a nested modal inside a shadow root closes without closing the parent", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const host = document.createElement("div");
      const shadow = host.attachShadow({ mode: "open" });
      parent.element.append(host);
      const child = create({ variant: "modal" });
      shadow.append(child.element);
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([true, false]);
      child.destroy();
      parent.destroy();
    });

    test("a detached nested standard sheet is pruned and does not block parent Escape", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "standard" });
      parent.element.append(child.element);
      child.open();
      // Remove without calling close() or destroy().
      child.element.remove();
      pressEscape(parent.element);
      expect(parent.isOpen()).toBe(false);
      child.destroy();
      parent.destroy();
    });

    test("child created before parent still closes only the child", () => {
      const child = create({ variant: "standard" });
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.element.append(child.element);
      parent.open();
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([true, false]);
      child.destroy();
      parent.destroy();
    });

    test("Escape from the parent outside an open standard child closes the parent", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      const sibling = document.createElement("button");
      parent.element.append(sibling);
      parent.open();
      const child = create({ variant: "standard" });
      parent.element.append(child.element);
      child.open();
      pressEscape(sibling);
      expect([parent.isOpen(), child.isOpen()]).toEqual([false, true]);
      child.destroy();
      parent.destroy();
    });

    test("a slotted nested sheet closes without closing the host sheet", () => {
      const host = document.createElement("div");
      const shadow = host.attachShadow({ mode: "open" });
      const parent = create({ variant: "standard" });
      const slot = document.createElement("slot");
      parent.element.append(slot);
      shadow.append(parent.element);
      document.body.append(host);
      parent.open();
      const child = create({ variant: "standard" });
      host.append(child.element);
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([true, false]);
      child.destroy();
      parent.destroy();
    });

    test("a standard child with closeOnEscape off does not block the parent", () => {
      const parent = create({ variant: "standard" });
      document.body.append(parent.element);
      parent.open();
      const child = create({ variant: "standard", closeOnEscape: false });
      parent.element.append(child.element);
      child.open();
      pressEscape(child.element);
      expect([parent.isOpen(), child.isOpen()]).toEqual([false, true]);
      child.destroy();
      parent.destroy();
    });
  });
}
