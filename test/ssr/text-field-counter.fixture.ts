// test/ssr/text-field-counter.fixture.ts
// Run in its own process by text-field-counter.test.ts so no JSDOM globals
// are installed when renderElement renders <m-text-field>.
import "./css.fixture";
import { expect, test } from "bun:test";
import { renderElement } from "../../src/ssr/index";

test("renderElement draws the character counter for maxlength with a value", () => {
  const html = renderElement("m-text-field", { label: "Nickname", value: "Ada", maxlength: "20" });
  expect(html).toContain('part="counter"');
  expect(html).toContain('role="note"');
  expect(html).toContain('aria-label="Character count, 3 of 20 characters entered"');
  expect(html).toContain(">3/20<");
});

test("renderElement draws 0/max for maxlength with an empty value", () => {
  const html = renderElement("m-text-field", { label: "Nickname", maxlength: "20" });
  expect(html).toContain('part="counter"');
  expect(html).toContain('role="note"');
  expect(html).toContain('aria-label="Character count, 0 of 20 characters entered"');
  expect(html).toContain(">0/20<");
});

test("renderElement draws both supporting text and counter together", () => {
  const html = renderElement("m-text-field", {
    label: "Nickname",
    value: "Ada",
    maxlength: "20",
    "supporting-text": "Shown on your profile",
  });
  expect(html).toContain('part="helper"');
  expect(html).toContain("Shown on your profile");
  expect(html).toContain('part="counter"');
  expect(html).toContain(">3/20<");
});

test("renderElement omits the counter when maxlength is absent", () => {
  const html = renderElement("m-text-field", {
    label: "Nickname",
    value: "Ada",
    "supporting-text": "Shown on your profile",
  });
  expect(html).toContain('part="helper"');
  expect(html).not.toContain('part="counter"');
});
