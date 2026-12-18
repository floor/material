import { afterEach, beforeEach, expect, test } from "bun:test";
import createTextField from "../../../src/components/text-field";
import type { TextFieldConfig } from "../../../src/components/text-field/types";
import { callbacksFixture } from "../callbacks.fixture";

const mount = callbacksFixture();
let messages: string[];
let previousMode: string | undefined;
let originalWarn: typeof console.warn;
beforeEach(() => {
  previousMode = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  originalWarn = console.warn;
  messages = [];
  console.warn = (...args: unknown[]) => { messages.push(args.map(String).join(" ")); };
});
afterEach(() => {
  console.warn = originalWarn;
  if (previousMode === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousMode;
});

const rowsClass = "mtrl-text-field--rows";
const maxRowsClass = "mtrl-text-field--max-rows";
const rowsVar = "--mtrl-text-field-rows";
const maxRowsVar = "--mtrl-text-field-max-rows";

test("rows sets the fixed-height class and custom property on a multiline field", () => {
  const field = mount(createTextField({ type: "multiline", label: "Notes", rows: 3 }));
  expect(field.element.classList.contains(rowsClass)).toBe(true);
  expect(field.element.classList.contains(maxRowsClass)).toBe(false);
  expect(field.element.style.getPropertyValue(rowsVar)).toBe("3");
  expect(field.element.style.getPropertyValue(maxRowsVar)).toBe("");
  expect(messages).toEqual([]);
});

test("maxRows sets the cap class and custom property on a multiline field", () => {
  const field = mount(createTextField({ type: "multiline", maxRows: 4 }));
  expect(field.element.classList.contains(maxRowsClass)).toBe(true);
  expect(field.element.classList.contains(rowsClass)).toBe(false);
  expect(field.element.style.getPropertyValue(maxRowsVar)).toBe("4");
  expect(field.element.style.getPropertyValue(rowsVar)).toBe("");
  expect(messages).toEqual([]);
});

test("rows wins over maxRows with a development warning", () => {
  const field = mount(createTextField({ type: "multiline", rows: 2, maxRows: 6 }));
  expect(field.element.classList.contains(rowsClass)).toBe(true);
  expect(field.element.classList.contains(maxRowsClass)).toBe(false);
  expect(field.element.style.getPropertyValue(rowsVar)).toBe("2");
  expect(field.element.style.getPropertyValue(maxRowsVar)).toBe("");
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("rows wins");
  expect(messages[0]).toContain("maxRows");
});

test("single-line fields ignore rows and maxRows with a development warning", () => {
  for (const config of [
    { rows: 3 },
    { maxRows: 3 },
    { rows: 3, maxRows: 4 },
  ]) {
    messages.length = 0;
    const field = mount(createTextField(config as TextFieldConfig));
    expect(field.element.classList.contains(rowsClass)).toBe(false);
    expect(field.element.classList.contains(maxRowsClass)).toBe(false);
    expect(field.element.style.getPropertyValue(rowsVar)).toBe("");
    expect(field.element.style.getPropertyValue(maxRowsVar)).toBe("");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("only to multiline");
  }
});

test("invalid rows or maxRows values are ignored with a development warning", () => {
  for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "abc", "", "2.5", null] as unknown[]) {
    messages.length = 0;
    const field = mount(createTextField({ type: "multiline", rows: value } as unknown as TextFieldConfig));
    expect(field.element.classList.contains(rowsClass)).toBe(false);
    expect(field.element.style.getPropertyValue(rowsVar)).toBe("");
    if (value !== null) {
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain("rows must be a positive integer");
    } else {
      expect(messages).toEqual([]);
    }
  }
  messages.length = 0;
  const bad = mount(createTextField({ type: "multiline", maxRows: 0 }));
  expect(bad.element.classList.contains(maxRowsClass)).toBe(false);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("maxRows must be a positive integer");
});

test("an invalid rows value leaves a valid maxRows in force", () => {
  const field = mount(createTextField({ type: "multiline", rows: 0, maxRows: 5 }));
  expect(field.element.classList.contains(rowsClass)).toBe(false);
  expect(field.element.classList.contains(maxRowsClass)).toBe(true);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("rows must be a positive integer");
});

test("production is silent for rows and maxRows diagnostics", () => {
  process.env.NODE_ENV = "production";
  const field = mount(createTextField({ type: "multiline", rows: 2, maxRows: 4 }));
  expect(field.element.classList.contains(rowsClass)).toBe(true);
  expect(messages).toEqual([]);
});
