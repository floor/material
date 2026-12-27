import { expect, test } from "bun:test";
import "./css.fixture";
import { renderElement } from "../../src/ssr";

const ICON = '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>';

test("server markup for <m-switch unselected-icon> includes the unselected handle icon", () => {
  const html = renderElement("m-switch", { "unselected-icon": ICON, "aria-label": "Off" });
  expect(html.includes("shadowrootmode")).toBe(true);
  expect(html).toContain("mtrl-switch--icons");
  expect(html).toContain("mtrl-switch__thumb-icon--unselected");
  expect(html).toContain('<path d="M5 11h14v2H5z"/>');
});
