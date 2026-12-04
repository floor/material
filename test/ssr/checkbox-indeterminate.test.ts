import { expect, test } from "bun:test";
import "./css.fixture";
import createCheckbox from "../../src/components/checkbox";
import { renderElement } from "../../src/ssr";
import { withServerScope } from "../../src/ssr/server-dom";
import { serializeNode } from "../../src/ssr/serialize";

const checkboxInput = (html: string): string => {
  const input = html.match(/<input\b[^>]*>/)?.[0];
  if (!input) throw new Error("Checkbox input was not rendered");
  return input;
};

test("the server-rendered checkbox element carries indeterminate on its host and input", () => {
  const mixed = renderElement("m-checkbox", { indeterminate: true, checked: true }, "Select all");
  expect(mixed).toMatch(/^<m-checkbox\b[^>]* indeterminate=""/);
  expect(mixed).toContain("mtrl-checkbox--indeterminate");
  expect(checkboxInput(mixed)).toContain(' indeterminate=""');
  expect(checkboxInput(mixed)).toContain(' checked=""');

  const checked = renderElement("m-checkbox", { indeterminate: false, checked: true }, "Select all");
  expect(checked).not.toContain(' indeterminate=""');
  expect(checkboxInput(checked)).toContain(' checked=""');
});

test("the server serializer reads the factory checkbox's live indeterminate property", () => {
  withServerScope(() => {
    const checkbox = createCheckbox({ label: "Select all", indeterminate: true });
    try {
      const input = () => checkboxInput(serializeNode(checkbox.element, () => undefined));
      expect(input()).toContain(' indeterminate=""');
      expect(input()).not.toContain(' checked=""');

      checkbox.check();
      expect(checkbox.input.indeterminate).toBe(false);
      expect(input()).not.toContain(' indeterminate=""');
      expect(input()).toContain(' checked=""');
    } finally {
      checkbox.destroy();
    }
  });
});
