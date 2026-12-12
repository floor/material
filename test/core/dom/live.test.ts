import { beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { createLiveRegion } from "../../../src/core/dom/live";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
const doc = dom.window.document;

describe("createLiveRegion", () => {
  let host: HTMLElement;

  beforeEach(() => {
    doc.body.innerHTML = "";
    host = doc.createElement("div");
    doc.body.append(host);
  });

  test("creates a polite atomic sr-only region mounted into container", () => {
    const region = createLiveRegion(host);
    expect(region.element.parentElement).toBe(host);
    expect(region.element.getAttribute("aria-live")).toBe("polite");
    expect(region.element.getAttribute("aria-atomic")).toBe("true");
    expect(region.element.getAttribute("role")).toBeNull();
    expect(region.element.style.position).toBe("absolute");
    expect(region.element.textContent).toBe("");
  });

  test("uses className instead of inline styles when provided", () => {
    const region = createLiveRegion(host, {
      className: "mtrl-search__status",
      role: "status",
      atomic: false,
    });
    expect(region.element.className).toBe("mtrl-search__status");
    expect(region.element.getAttribute("role")).toBe("status");
    expect(region.element.getAttribute("aria-live")).toBe("polite");
    expect(region.element.getAttribute("aria-atomic")).toBeNull();
    expect(region.element.getAttribute("style")).toBeNull();
  });

  test("supports assertive politeness and alert role", () => {
    const region = createLiveRegion(host, {
      politeness: "assertive",
      role: "alert",
    });
    expect(region.element.getAttribute("aria-live")).toBe("assertive");
    expect(region.element.getAttribute("role")).toBe("alert");
  });

  test("announces, deduplicates identical messages, clears, reparents, and destroys", () => {
    const region = createLiveRegion(host);
    region.announce("May 2026");
    expect(region.element.textContent).toBe("May 2026");

    region.announce("May 2026");
    expect(region.element.textContent).toBe("May 2026");

    region.clear();
    expect(region.element.textContent).toBe("");

    const modal = doc.createElement("dialog");
    doc.body.append(modal);
    region.mount(modal);
    expect(region.element.parentElement).toBe(modal);

    region.destroy();
    expect(region.element.parentElement).toBeNull();
  });
});
