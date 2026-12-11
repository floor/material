import { beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { addIdRef, removeIdRef } from "../../../src/core/dom/attributes";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
const doc = dom.window.document;

describe("addIdRef and removeIdRef", () => {
  let el: HTMLElement;

  beforeEach(() => {
    el = doc.createElement("button");
  });

  test("sets the attribute when absent and avoids duplicates", () => {
    addIdRef(el, "aria-describedby", "tip-1");
    expect(el.getAttribute("aria-describedby")).toBe("tip-1");

    addIdRef(el, "aria-describedby", "tip-1");
    expect(el.getAttribute("aria-describedby")).toBe("tip-1");
  });

  test("preserves existing ids when adding and removes only its own id", () => {
    el.setAttribute("aria-describedby", "app-hint  other-hint");
    addIdRef(el, "aria-describedby", "badge-1");
    expect(el.getAttribute("aria-describedby")).toBe("app-hint other-hint badge-1");

    removeIdRef(el, "aria-describedby", "badge-1");
    expect(el.getAttribute("aria-describedby")).toBe("app-hint other-hint");
  });

  test("removes the attribute once the last id is removed", () => {
    addIdRef(el, "aria-describedby", "tip-1");
    removeIdRef(el, "aria-describedby", "tip-1");
    expect(el.hasAttribute("aria-describedby")).toBe(false);
  });

  test("is a no-op when removing an id from an absent attribute", () => {
    removeIdRef(el, "aria-describedby", "missing");
    expect(el.hasAttribute("aria-describedby")).toBe(false);
  });
});
