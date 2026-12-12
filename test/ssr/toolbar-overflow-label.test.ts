import { describe, expect, test } from "bun:test";
import { renderElement } from "../../src/ssr/index";

describe("SSR toolbar overflow menu accessible name", () => {
  test("names the slotted overflow menu after the toolbar's default overflow button", () => {
    const html = renderElement(
      "m-toolbar",
      { "aria-label": "Actions" },
      '<m-menu slot="overflow"><m-menu-item value="copy">Copy</m-menu-item></m-menu>',
      { styles: "link", cssBase: "/styles" },
    );
    expect(html).toContain('role="menu"');
    expect(html).toContain('aria-label="More options"');
    expect(html).not.toContain('aria-label="Menu"');
  });

  test("respects a custom overflow-label on the toolbar", () => {
    const html = renderElement(
      "m-toolbar",
      { "aria-label": "Actions", "overflow-label": "Extra actions" },
      '<m-menu slot="overflow"><m-menu-item value="copy">Copy</m-menu-item></m-menu>',
      { styles: "link", cssBase: "/styles" },
    );
    expect(html).toContain('aria-label="Extra actions"');
    expect(html).not.toContain('aria-label="Menu"');
  });

  test("preserves an explicit aria-label authored on the overflow menu", () => {
    const html = renderElement(
      "m-toolbar",
      { "aria-label": "Actions" },
      '<m-menu slot="overflow" aria-label="Custom overflow"><m-menu-item value="copy">Copy</m-menu-item></m-menu>',
      { styles: "link", cssBase: "/styles" },
    );
    expect(html).toContain('aria-label="Custom overflow"');
  });
});
