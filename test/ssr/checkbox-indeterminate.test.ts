import { expect, test } from "bun:test";
import "./css.fixture";
import createCheckbox from "../../src/components/checkbox";
import { checkboxElement } from "../../src/elements/checkbox";
import { createElementClass } from "../../src/elements/define";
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
  expect(() => renderElement("m-checkbox", { indeterminate: Number.NaN })).toThrow(
    "Invalid value for attribute: indeterminate",
  );
});

test("changing the checkbox host attribute updates the live mixed state", () => {
  withServerScope(({ document, mount }) => {
    customElements.define("m-checkbox", createElementClass(checkboxElement.spec));
    const host = document.createElement("m-checkbox");
    host.setAttribute("indeterminate", "");
    mount(host);

    expect(host.indeterminate).toBe(true);
    host.removeAttribute("indeterminate");
    expect(host.indeterminate).toBe(false);
    host.setAttribute("indeterminate", "");
    expect(host.indeterminate).toBe(true);
    expect(host.checked).toBe(false);
  });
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
