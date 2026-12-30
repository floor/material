// test/ssr/select-field-defaults.test.ts
//
// Server-rendered <m-select> owns its field's shape too: text-field defaults
// for multiline/rows or suggestions must not change the server markup.
import { afterEach, expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import "./css.fixture";
import { renderElement } from "../../src/ssr";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";

afterEach(() => clearGlobalDefaults());

const render = () => {
  const html = renderElement("m-select", { label: "Fruit", "aria-label": "Fruit" }, '<m-select-option value="apple">Apple</m-select-option>');
  return parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!.querySelector("template")!.content;
};

test("m-select server field stays one line when text-field defaults set multiline and rows", () => {
  setComponentDefaults("text-field", { type: "multiline", rows: 3 });
  const root = render();
  const input = root.querySelector("input");
  expect(input).not.toBeNull();
  expect(input!.getAttribute("type")).toBe("text");
  expect(root.querySelector("textarea")).toBeNull();
  expect(root.querySelector(".mtrl-text-field--multiline")).toBeNull();
  expect(root.querySelector(".mtrl-text-field--rows")).toBeNull();
  expect(root.querySelector(".mtrl-text-field--max-rows")).toBeNull();
  expect(root.querySelector(".mtrl-text-field")?.getAttribute("style") ?? "").not.toContain("--mtrl-text-field-rows");
  expect(root.querySelector(".mtrl-text-field")?.getAttribute("style") ?? "").not.toContain("--mtrl-text-field-max-rows");
  expect(input!.getAttribute("aria-autocomplete")).toBeNull();
});

test("m-select server field stays one line when text-field defaults use the legacy multiline spelling", () => {
  (setComponentDefaults as (name: string, config: Record<string, unknown>) => void)("text-field", { multiline: true });
  const root = render();
  const input = root.querySelector("input");
  expect(input).not.toBeNull();
  expect(input!.getAttribute("type")).toBe("text");
  expect(root.querySelector("textarea")).toBeNull();
  expect(root.querySelector(".mtrl-text-field--multiline")).toBeNull();
  expect(input!.getAttribute("aria-autocomplete")).toBeNull();
});

test("m-select server field has no suggestions when text-field defaults set suggestions", () => {
  setComponentDefaults("text-field", {
    suggestions: [{ text: "Apple" }],
  });
  const root = render();
  const input = root.querySelector("input");
  expect(input).not.toBeNull();
  expect(root.querySelector("textarea")).toBeNull();
  expect(root.querySelector(".mtrl-text-field--multiline")).toBeNull();
  expect(input!.getAttribute("aria-autocomplete")).toBeNull();
});
