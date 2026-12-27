import { expect, test } from "bun:test";
import "./css.fixture";
import { renderElement } from "../../src/ssr";

const ICON = '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>';

test("server markup for <m-switch unselected-icon> includes the unselected handle icon", () => {
  const html = renderElement("m-switch", { "unselected-icon": ICON, "aria-label": "Off" });
  expect(html.includes("shadowrootmode")).toBe(true);
  expect(html).toContain("mtrl-switch--icons");
  const shadow = /<template\b[^>]*\bshadowrootmode="open"[^>]*>([\s\S]*?)<\/template>/.exec(html)?.[1] ?? "";
  const unselected = /<span\b[^>]*\bmtrl-switch__thumb-icon--unselected\b[^>]*>[\s\S]*?<\/span>/.exec(shadow)?.[0] ?? "";
  expect(unselected).toContain("mtrl-switch__thumb-icon--unselected");
  expect(unselected).toContain('<path d="M5 11h14v2H5z"></path>');
});
