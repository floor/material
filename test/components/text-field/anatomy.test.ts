// test/components/text-field/anatomy.test.ts
//
// The root holds the field (the container every slot is drawn in)
// and, under it, the supporting text row with the helper and the counter.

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
import { withCounter } from "../../../src/components/text-field/features/counter";
import * as rowHelpers from "../../../src/components/text-field/features/field";
import { createBase, withElement } from "../../../src/core/compose/component";
import { withLifecycle } from "../../../src/core/compose/features/lifecycle";

const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
const mount = (config: Record<string, unknown> = {}) => {
  const field = createTextField({ label: "Name", ...config } as never);
  document.body.append(field.element);
  return field;
};
const names = (el: Element) => [...el.children].map((child) => child.className.split(" ")[0].replace("mtrl-text-field__", ""));
const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
};

beforeEach(() => { document.body.innerHTML = ""; });
afterAll(() => dom.window.close());

test("the supporting row uses shared module operations", () => {
  expect([
    typeof Reflect.get(rowHelpers, "ensureSupportingRow"),
    typeof Reflect.get(rowHelpers, "releaseSupportingRow"),
    typeof Reflect.get(rowHelpers, "supportingRow"),
  ]).toEqual(["function", "function", "undefined"]);
});

describe("text field anatomy", () => {
  test("the root holds the field, then the supporting text row", () => {
    const field = mount({ variant: "outlined", leadingIcon: ICON, trailingIcon: ICON, prefixText: "$", supportingText: "Help" });
    expect(names(field.element)).toEqual(["field", "supporting"]);
    expect(field.field.className).toBe("mtrl-text-field__field");
    expect(names(field.field)).toEqual(["sizer", "label", "input-insets", "outline", "leading-icon", "trailing-icon", "prefix"]);
    expect(names(field.element.querySelector(".mtrl-text-field__supporting")!)).toEqual(["helper"]);
  });

  test("the public element and input are unchanged: the root and the input", () => {
    const field = mount();
    expect(field.element.classList.contains("mtrl-text-field")).toBe(true);
    expect(field.input.parentElement?.className).toBe("mtrl-text-field__input-insets");
    expect(field.input.parentElement?.parentElement).toBe(field.field);
    expect(field.field.parentElement).toBe(field.element);
  });

  test("the row exists only while it holds something", () => {
    const field = mount();
    expect(names(field.element)).toEqual(["field"]);
    field.setSupportingText("Help");
    expect(names(field.element)).toEqual(["field", "supporting"]);
    expect(field.supportingTextElement?.parentElement?.className).toBe("mtrl-text-field__supporting");
    field.removeSupportingText();
    expect(names(field.element)).toEqual(["field"]);
  });

  test("slots set later go into the field", () => {
    const field = mount();
    field.setLeadingIcon(ICON).setSuffixText("kg");
    expect(field.field.querySelector(".mtrl-text-field__leading-icon")).not.toBeNull();
    expect(field.element.querySelector(":scope > .mtrl-text-field__leading-icon, :scope > .mtrl-text-field__suffix")).toBeNull();
  });
});

describe("text field character counter", () => {
  const counter = (field: { element: HTMLElement }) => field.element.querySelector<HTMLElement>(".mtrl-text-field__counter");
  const supporting = (field: { element: HTMLElement }) =>
    field.element.querySelector<HTMLElement>(":scope > .mtrl-text-field__supporting");
  const settleAttributes = () => new Promise(resolve => setTimeout(resolve, 0));

  for (const helperFirst of [true, false]) {
    test(`the row survives removing the ${helperFirst ? "helper" : "counter"} first`, async () => {
      const field = mount({ maxLength: 10, supportingText: "Help" });
      const row = supporting(field)!;
      const survivor = helperFirst ? counter(field)! : field.supportingTextElement!;
      const removeHelper = () => field.removeSupportingText();
      const removeCounter = async () => {
        field.input.removeAttribute("maxlength");
        await settleAttributes();
      };
      try {
        if (helperFirst) removeHelper();
        else await removeCounter();
        expect(supporting(field)).toBe(row);
        expect(row.firstElementChild).toBe(survivor);
        expect(field.input.getAttribute("aria-describedby")).toBe(survivor.id);

        if (helperFirst) field.setSupportingText("Again");
        else {
          field.input.setAttribute("maxlength", "8");
          await settleAttributes();
        }
        expect(supporting(field)).toBe(row);
        expect(names(row)).toEqual(["helper", "counter"]);

        if (helperFirst) {
          removeHelper();
          await removeCounter();
        } else {
          await removeCounter();
          removeHelper();
        }
        expect(supporting(field)).toBeNull();
        expect(field.input.hasAttribute("aria-describedby")).toBe(false);
        field.setSupportingText("New row");
        expect(supporting(field)).not.toBe(row);
        expect(field.supportingTextElement?.parentElement).toBe(supporting(field));
      } finally {
        field.destroy();
      }
    });
  }

  for (const helperFirst of [true, false]) {
    test(`the ${helperFirst ? "helper" : "counter"} reuses a replacement direct row and ignores a nested decoy`, async () => {
      const field = mount({ maxLength: 10, supportingText: "Help" });
      const row = supporting(field)!;
      const replacement = row.cloneNode() as HTMLElement;
      const decoy = row.cloneNode() as HTMLElement;
      try {
        field.removeSupportingText();
        field.input.removeAttribute("maxlength");
        await settleAttributes();
        field.field.append(decoy);
        field.element.append(replacement);
        if (helperFirst) field.setSupportingText("Again");
        field.input.setAttribute("maxlength", "8");
        await settleAttributes();
        if (!helperFirst) field.setSupportingText("Again");
        expect(supporting(field)).toBe(replacement);
        expect(names(replacement)).toEqual(["helper", "counter"]);
        expect(decoy.childElementCount).toBe(0);
        field.removeSupportingText();
        field.input.removeAttribute("maxlength");
        await settleAttributes();
        expect(supporting(field)).toBeNull();
        expect(decoy.parentElement).toBe(field.field);
      } finally {
        field.destroy();
      }
    });
  }

  test("no maxlength, no counter", () => {
    expect(counter(mount())).toBeNull();
  });

  test("the counter reserves one draw at construction and formats its ID on first use", () => {
    const component = withLifecycle()(withElement()(createBase({})));
    const input = document.createElement("input");
    const toString = Number.prototype.toString;
    const random = Math.random;
    const counts: number[] = [];
    let draws = 0;
    let formats = 0;
    let firstId: string | undefined;
    let lastId: string | undefined;
    try {
      Math.random = () => {
        draws++;
        return 0.123456789;
      };
      Number.prototype.toString = function (radix?: number) {
        if (radix === 36 && this.valueOf() === 0.123456789) formats++;
        return toString.call(this, radix);
      };
      const stage = withCounter({})({ ...component, input });
      counts.push(formats);
      input.maxLength = 8;
      stage.updateCounter();
      counts.push(formats);
      firstId = counter(stage)?.id;
      input.removeAttribute("maxlength");
      stage.updateCounter();
      input.maxLength = 10;
      stage.updateCounter();
      counts.push(formats);
      lastId = counter(stage)?.id;
    } finally {
      Number.prototype.toString = toString;
      Math.random = random;
      component.lifecycle.destroy();
    }
    expect(draws).toBe(1);
    expect(counts).toEqual([0, 1, 1]);
    expect(firstId).toBe("mtrl-text-field-counter-4fzzzxj");
    expect(lastId).toBe(firstId);
  });

  test("shows count/max at the end of the row, after the helper", () => {
    const field = mount({ maxLength: 20, value: "Ada", supportingText: "Help" });
    expect(names(field.element.querySelector(".mtrl-text-field__supporting")!)).toEqual(["helper", "counter"]);
    expect(counter(field)?.textContent).toBe("3/20");
    // A helper set after the counter still comes first.
    field.setSupportingText("Other");
    expect(names(field.element.querySelector(".mtrl-text-field__supporting")!)).toEqual(["helper", "counter"]);
  });

  test("follows typing and setValue", () => {
    const field = mount({ maxLength: 10 });
    expect(counter(field)?.textContent).toBe("0/10");
    expect(counter(field)?.getAttribute("role")).toBe("note");
    expect(counter(field)?.getAttribute("aria-label")).toBe("Character count, 0 of 10 characters entered");
    type(field.input as HTMLInputElement, "Grace");
    expect(counter(field)?.textContent).toBe("5/10");
    expect(counter(field)?.getAttribute("aria-label")).toBe("Character count, 5 of 10 characters entered");
    field.setValue("Ada");
    expect(counter(field)?.textContent).toBe("3/10");
    expect(counter(field)?.getAttribute("aria-label")).toBe("Character count, 3 of 10 characters entered");
  });

  test("describes the input, alongside the helper", () => {
    const field = mount({ maxLength: 10, supportingText: "Help" });
    const ids = field.input.getAttribute("aria-describedby")!.split(" ");
    expect(ids).toContain(counter(field)!.id);
    expect(ids).toContain(field.supportingTextElement!.id);
  });

  test("a maxlength set or removed later adds or removes it", async () => {
    const field = mount();
    field.input.setAttribute("maxlength", "8");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(counter(field)?.textContent).toBe("0/8");
    field.input.removeAttribute("maxlength");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(counter(field)).toBeNull();
    expect(field.input.hasAttribute("aria-describedby")).toBe(false);
    expect(names(field.element)).toEqual(["field"]);
  });

  test("direct maxlength removal clears the original counter token even after an ID edit", async () => {
    const field = mount({ supportingText: "Help" });
    const helperId = field.supportingTextElement!.id;
    try {
      field.input.setAttribute("aria-describedby", `outside ${helperId}`);
      field.input.setAttribute("maxlength", "8");
      await settleAttributes();
      const first = counter(field)!;
      const id = first.id;
      expect(field.input.getAttribute("aria-describedby")).toBe(`outside ${helperId} ${id}`);
      first.id = "changed";
      field.input.removeAttribute("maxlength");
      await settleAttributes();
      expect(counter(field)).toBeNull();
      expect(field.input.getAttribute("aria-describedby")).toBe(`outside ${helperId}`);
      field.input.setAttribute("maxlength", "10");
      await settleAttributes();
      expect(counter(field)).not.toBe(first);
      expect(counter(field)?.id).toBe(id);
      expect(counter(field)?.textContent).toBe("0/10");
      expect(field.input.getAttribute("aria-describedby")).toBe(`outside ${helperId} ${id}`);
    } finally {
      field.destroy();
    }
  });

  test("error is the field's: the counter only follows the root class", () => {
    const field = mount({ maxLength: 10 });
    field.setError(true);
    expect(counter(field)!.className).toBe("mtrl-text-field__counter");
    expect(field.element.classList.contains("mtrl-text-field--error")).toBe(true);
  });
});
