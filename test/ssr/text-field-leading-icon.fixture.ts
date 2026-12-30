// test/ssr/text-field-leading-icon.fixture.ts
// Run in its own process by text-field-leading-icon.test.ts so no JSDOM globals
// are installed when renderElement renders <m-text-field>.
import "./css.fixture";
import { expect, test } from "bun:test";
import { renderElement } from "../../src/ssr/index";

const ICON = '<svg viewBox="0 0 24 24"></svg>';

// The shadow root's <style> block names the icon classes too, so assertions run
// on the markup with the style stripped.
const markup = (html: string): string => html.replace(/<style>[\s\S]*?<\/style>/, "");

test("renderElement draws the leading icon as a labelled button before the input", () => {
  const html = markup(renderElement("m-text-field", {
    label: "Date",
    "leading-icon": ICON,
    "leading-icon-label": "Pick date",
  }));
  expect(html).toContain('<button part="leading-icon" aria-label="Pick date" class="mtrl-text-field__leading-icon mtrl-text-field__leading-icon--button" type="button">');
  // The button precedes the input in the markup, so Tab lands on it first
  expect(html.indexOf("__leading-icon--button")).toBeLessThan(html.indexOf("mtrl-text-field__input"));
});

test("renderElement keeps a label-less leading icon a decorative span", () => {
  const html = markup(renderElement("m-text-field", { label: "Date", "leading-icon": ICON }));
  expect(html).toContain('<span part="leading-icon" aria-hidden="true" class="mtrl-text-field__leading-icon">');
  expect(html).not.toContain("--button");
});

test("renderElement omits the leading icon when it is absent", () => {
  const html = markup(renderElement("m-text-field", { label: "Date" }));
  expect(html).not.toContain("leading-icon");
});
