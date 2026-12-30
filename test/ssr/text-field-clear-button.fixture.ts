// test/ssr/text-field-clear-button.fixture.ts
// Run in its own process by text-field-clear-button.test.ts so no JSDOM globals
// are installed when renderElement renders <m-text-field>.
import "./css.fixture";
import { expect, test } from "bun:test";
import { renderElement } from "../../src/ssr/index";

test("renderElement draws the hidden cancel button for clear-button", () => {
  const html = renderElement("m-text-field", { label: "Search", "clear-button": true, value: "Ada" });
  expect(html).toContain('class="mtrl-text-field__clear-button"');
  expect(html).toContain('aria-label="Clear text"');
  expect(html).toContain('type="button"');
  // Not focused on the server, so hidden like the client's initial markup.
  expect(html).toContain('hidden=""');
  expect(html).toContain('mtrl-text-field--with-clear-button');
});

test("renderElement omits the cancel button without the attribute", () => {
  const html = renderElement("m-text-field", { label: "Search", value: "Ada" });
  expect(html).not.toContain('aria-label="Clear text"');
  expect(html).not.toContain('--with-clear-button"');
});
