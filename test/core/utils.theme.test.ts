// test/core/utils.theme.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../dom-globals";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
// The theme module captures its observer at import, so the swap has to happen
// before the import below; snapshot immediately before the writes and put the
// globals back when the file is done.
const saved = snapshotGlobals(["window", "document", "MutationObserver", "getComputedStyle"]);
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
(globalThis as any).MutationObserver = dom.window.MutationObserver;
(globalThis as any).getComputedStyle = dom.window.getComputedStyle.bind(dom.window);

afterAll(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

const { onThemeChange, getThemeColor } = await import("../../src/core/utils/theme");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("theme utils", () => {
  test("onThemeChange fires for data-theme set on <html> and on <body>", async () => {
    let calls = 0;
    const off = onThemeChange(() => calls++);
    document.documentElement.setAttribute("data-theme", "vibrant");
    await tick();
    expect(calls).toBe(1);
    document.body.setAttribute("data-theme-mode", "dark");
    await tick();
    expect(calls).toBe(2);
    off();
    document.documentElement.setAttribute("data-theme", "expressive");
    await tick();
    expect(calls).toBe(2);
  });

  test("theme subscriptions are isolated by document", async () => {
    const other = document.implementation.createHTMLDocument("Other theme");
    const seen: string[] = [];
    const offMain = onThemeChange(() => seen.push("main"));
    const offOther = onThemeChange(() => seen.push("other"), other);
    try {
      other.documentElement.setAttribute("data-theme", "vibrant");
      await tick();
      expect(seen).toEqual(["other"]);
      document.body.setAttribute("data-theme-mode", "light");
      await tick();
      expect(seen).toEqual(["other", "main"]);
      offOther();
      const offNew = onThemeChange(() => seen.push("new"), other);
      try {
        offOther();
        other.documentElement.setAttribute("data-theme", "expressive");
        await tick();
        expect(seen).toEqual(["other", "main", "new"]);
      } finally { offNew(); }
    } finally { offMain(); offOther(); }
  });

  // A theme set on a section, a card or a dark panel
  test("onThemeChange fires for data-theme set on any element in the document", async () => {
    let calls = 0;
    const off = onThemeChange(() => calls++);
    const section = document.createElement("section");
    const card = document.createElement("div");
    section.append(card);
    document.body.append(section);
    card.setAttribute("data-theme-mode", "dark");
    await tick();
    expect(calls).toBe(1);
    section.setAttribute("data-theme", "vibrant");
    await tick();
    expect(calls).toBe(2);
    card.setAttribute("class", "unrelated");
    await tick();
    expect(calls).toBe(2);
    off();
    section.remove();
  });

  test("getThemeColor reads the theme where the given element sits", () => {
    document.documentElement.style.setProperty("--mtrl-sys-color-primary", "#6750a4");
    const panel = document.createElement("div");
    // JSDOM does not inherit custom properties: the tokens sit on the element
    panel.style.setProperty("--mtrl-sys-color-primary", "#d0bcff");
    expect(getThemeColor("sys-color-primary", { element: panel })).toBe("#6750a4");
    document.body.append(panel);
    expect(getThemeColor("sys-color-primary", { element: panel })).toBe("#d0bcff");
    expect(getThemeColor("sys-color-primary", { element: panel, alpha: 0.5 })).toBe("rgba(208, 188, 255, 0.5)");
    // 0.10 derived the -rgb twin the themes no longer declare; 3.0.0 does not
    expect(getThemeColor("sys-color-primary-rgb", { element: panel })).toBe("");
    expect(getThemeColor("sys-color-primary-rgb", { element: panel, fallback: "x" })).toBe("x");
    expect(getThemeColor("sys-color-nope", { element: panel, fallback: "#123456" })).toBe("#123456");
    expect(getThemeColor("sys-color-primary")).toBe("#6750a4");
    panel.remove();
  });

  test("getThemeColor falls back when the variable is not defined", () => {
    expect(getThemeColor("sys-color-nope", { fallback: "#123456" })).toBe("#123456");
  });

  test("getThemeColor reads a colour role and turns a hex into rgba with alpha", () => {
    document.documentElement.style.setProperty("--mtrl-sys-color-primary", "#6750a4");
    expect(getThemeColor("sys-color-primary")).toBe("#6750a4");
    expect(getThemeColor("sys-color-primary", { alpha: 0.5 })).toBe("rgba(103, 80, 164, 0.5)");
  });

  // The themes no longer declare --mtrl-sys-color-*-rgb, and 3.0.0 no
  // longer derives them: an '-rgb' name is an undeclared variable like any other.
  test("3.0.0 derives no -rgb twin: the role with alpha replaces it", () => {
    document.documentElement.style.setProperty("--mtrl-sys-color-on-primary", "#fff");
    expect(getThemeColor("sys-color-on-primary-rgb")).toBe("");
    expect(getThemeColor("sys-color-on-primary", { alpha: 0.1 })).toBe("rgba(255, 255, 255, 0.1)");
    expect(getThemeColor("sys-color-nope-rgb", { fallback: "0, 0, 0" })).toBe("0, 0, 0");
  });
});
