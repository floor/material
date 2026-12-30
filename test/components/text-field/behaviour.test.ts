// test/components/text-field/behaviour.test.ts
//
// The supporting text and error state stayed in step only when the
// error feature and the API happened to hold the same copy of the component,
// and density ran before the input it styles existed.

import { describe, test, expect, beforeEach, afterAll } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement",
  "HTMLTextAreaElement", "Element", "Node", "Event", "MouseEvent",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver",
]) {
  g[key] = (dom.window as any)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField from "../../../src/components/text-field";
import { TEXT_FIELD_EVENTS } from "../../../src/components/text-field/constants";
import { withSupportingText } from "../../../src/components/text-field/features/supporting-text";
import { createBase, withElement } from "../../../src/core/compose/component";
import { withLifecycle } from "../../../src/core/compose/features/lifecycle";

const mount = (config: Record<string, unknown> = {}) => {
  const field = createTextField({ label: "Name", ...config } as never);
  document.body.append(field.element);
  return field;
};
const helper = (field: { element: HTMLElement }) => field.element.querySelector<HTMLElement>(".mtrl-text-field__helper");
const hasError = (field: { element: HTMLElement }) => field.element.classList.contains("mtrl-text-field--error");

beforeEach(() => { document.body.innerHTML = ""; });
afterAll(() => dom.window.close());

test("the supporting-text stage exposes a live data method through a spread", () => {
  const stage = withSupportingText({})(withLifecycle()(withElement()(createBase({}))));
  const earlier = { ...stage };
  const descriptor = Object.getOwnPropertyDescriptor(stage, "getSupportingTextElement");
  expect({
    oldGetter: typeof Object.getOwnPropertyDescriptor(stage, "supportingTextElement")?.get,
    method: typeof descriptor?.value,
    enumerable: descriptor?.enumerable,
  }).toEqual({ oldGetter: "undefined", method: "function", enumerable: true });

  const read = descriptor!.value as () => HTMLElement | null;
  const readEarlier = Object.getOwnPropertyDescriptor(earlier, "getSupportingTextElement")!.value as typeof read;
  const expectBoth = (element: HTMLElement | null) => {
    expect(read()).toBe(element);
    expect(readEarlier()).toBe(element);
  };
  expectBoth(null);
  stage.setSupportingText("First");
  const first = helper(stage)!;
  expect(first).not.toBeNull();
  expectBoth(first);
  stage.setSupportingText("Updated");
  expect(helper(stage)).toBe(first);
  expect(first.textContent).toBe("Updated");
  expectBoth(first);
  stage.removeSupportingText();
  expectBoth(null);
  stage.setSupportingText("Second");
  const second = helper(stage)!;
  expect(second).not.toBeNull();
  expect(second).not.toBe(first);
  expectBoth(second);
  stage.lifecycle.destroy();
  expectBoth(null);
});

test("the helper ID formats on first use and is cached across removals", () => {
  const component = withLifecycle()(withElement()(createBase({})));
  const toString = Number.prototype.toString;
  const random = Math.random;
  const counts: number[] = [];
  let draws = 0;
  let formats = 0;
  try {
    Math.random = () => {
      draws++;
      return 0.123456789;
    };
    Number.prototype.toString = function (radix?: number) {
      if (radix === 36 && this.valueOf() === 0.123456789) formats++;
      return toString.call(this, radix);
    };
    const stage = withSupportingText({})(component);
    counts.push(formats);
    stage.setSupportingText("First");
    counts.push(formats);
    stage.removeSupportingText();
    stage.setSupportingText("Second");
    counts.push(formats);
  } finally {
    Number.prototype.toString = toString;
    Math.random = random;
    component.lifecycle.destroy();
  }
  expect(draws).toBe(1);
  expect(counts).toEqual([0, 1, 1]);
});

describe("text field supporting text and error state", () => {
  test("ending an error restores helper text set through the API", () => {
    const field = mount();
    field.setSupportingText("Helper");
    field.setError(true, "Bad");
    expect(helper(field)?.textContent).toBe("Bad");
    field.setError(false);
    expect(helper(field)?.textContent).toBe("Helper");
    expect(helper(field)?.classList.contains("mtrl-text-field__helper--error")).toBe(false);
  });

  test("supportingTextElement is the element on screen, not a snapshot", () => {
    const field = mount();
    expect(field.supportingTextElement).toBeNull();
    field.setSupportingText("First");
    expect(field.supportingTextElement).toBe(helper(field));
    field.setSupportingText("Second");
    expect(field.supportingTextElement?.textContent).toBe("Second");
    field.removeSupportingText();
    expect(field.supportingTextElement).toBeNull();
  });

  test("supportingTextElement sees direct DOM removal and replacement synchronously", () => {
    const field = mount({ supportingText: "First" });
    const first = field.supportingTextElement!;
    const row = first.parentElement!;
    first.remove();
    expect(field.supportingTextElement).toBeNull();
    const replacement = first.cloneNode() as HTMLElement;
    row.prepend(replacement);
    expect(field.supportingTextElement).toBe(replacement);
    field.destroy();
  });

  test("message-free error styling follows the current helper", () => {
    const field = mount();
    for (const text of ["First", "Second"]) {
      field.setSupportingText(text);
      const current = field.supportingTextElement!;
      field.setError(true);
      expect(field.supportingTextElement).toBe(current);
      expect(current.classList.contains("mtrl-text-field__helper--error")).toBe(true);
      field.setError(false);
      expect(current.classList.contains("mtrl-text-field__helper--error")).toBe(false);
      expect(current.textContent).toBe(text);
      field.removeSupportingText();
      expect(field.supportingTextElement).toBeNull();
    }
    field.destroy();
  });

  test("ending an error with an empty message clears the helper description", () => {
    const field = mount({ supportingText: "Help" });
    field.input.setAttribute("aria-describedby", `outside ${field.supportingTextElement!.id}`);
    field.setError(true, "Bad");
    field.setError(false, "");
    expect(field.supportingTextElement).toBeNull();
    expect(field.input.getAttribute("aria-describedby")).toBe("outside");
    expect(field.input.hasAttribute("aria-invalid")).toBe(false);
    field.destroy();
  });

  for (const configured of [true, false]) {
    test(`a ${configured ? "configured" : "runtime"} helper keeps its ID across remove and re-add`, () => {
      const field = mount(configured ? { supportingText: "First" } : {});
      if (!configured) {
        expect(field.supportingTextElement).toBeNull();
        field.setSupportingText("First");
      }
      const first = field.supportingTextElement!;
      field.input.setAttribute("aria-describedby", `outside ${first.id}`);
      field.removeSupportingText();
      expect(field.input.getAttribute("aria-describedby")).toBe("outside");
      field.setSupportingText("Again");
      expect(field.supportingTextElement).not.toBe(first);
      expect(field.supportingTextElement?.id).toBe(first.id);
      expect(field.input.getAttribute("aria-describedby")).toBe(`outside ${first.id}`);
      field.destroy();
      expect(field.input.getAttribute("aria-describedby")).toBe("outside");
    });
  }

  test("a mutated helper ID does not leave a stale described-by token", () => {
    const field = mount({ supportingText: "Help" });
    const node = field.supportingTextElement!;
    const id = node.id;
    field.input.setAttribute("aria-describedby", `outside ${id}`);
    node.id = "changed";
    field.removeSupportingText();
    expect(field.input.getAttribute("aria-describedby")).toBe("outside");
    field.setSupportingText("Again");
    expect(field.supportingTextElement?.id).toBe(id);
    field.destroy();
  });

  test("replacing or removing the supporting text leaves the error state alone", () => {
    const field = mount({ supportingText: "Helper" });
    field.setError(true);
    field.setSupportingText("Other");
    expect([hasError(field), field.isError(), field.input.getAttribute("aria-invalid")]).toEqual([true, true, "true"]);
    field.removeSupportingText();
    expect([hasError(field), field.isError(), field.input.getAttribute("aria-invalid")]).toEqual([true, true, "true"]);
    field.setError(false);
    expect([hasError(field), field.isError(), field.input.hasAttribute("aria-invalid")]).toEqual([false, false, false]);
  });

  test("error text passed to setSupportingText colours the helper, not the field", () => {
    const field = mount();
    field.setSupportingText("Check this", true);
    expect(helper(field)?.classList.contains("mtrl-text-field__helper--error")).toBe(true);
    expect(hasError(field)).toBe(false);
  });

  test("a configured error shows on the field and its helper", () => {
    const field = mount({ error: true, supportingText: "Required" });
    expect(hasError(field)).toBe(true);
    expect(helper(field)?.classList.contains("mtrl-text-field__helper--error")).toBe(true);
  });
});

describe("text field density reaches the input", () => {
  test("data-density is set on the input as well as the root", () => {
    const field = mount({ density: "compact" });
    expect(field.element.getAttribute("data-density")).toBe("compact");
    expect(field.input.getAttribute("data-density")).toBe("compact");
  });
});

test("the leading action has a public event constant", () => {
  expect(TEXT_FIELD_EVENTS).toHaveProperty("LEADING", "leading");
});
