import { describe, expect, test } from "bun:test";
import { createTextField, createTextFieldGroup } from "../../../src/components/text-field";
import { callbacksFixture } from "../callbacks.fixture";

const mount = callbacksFixture();

describe("createTextFieldGroup", () => {
  test("creates a stacked (vertical) group by default with role=group and mounts fields in order", () => {
    const f1 = createTextField({ label: "First" });
    const f2 = createTextField({ label: "Second" });
    const group = mount(createTextFieldGroup({
      fields: [f1, f2],
      ariaLabel: "Full name",
    }));

    expect(group.orientation).toBe("vertical");
    expect(group.element.getAttribute("role")).toBe("group");
    expect(group.element.getAttribute("aria-label")).toBe("Full name");
    expect(group.element.classList.contains("mtrl-text-field-group")).toBe(true);
    expect(group.element.classList.contains("mtrl-text-field-group--vertical")).toBe(true);
    expect(group.element.children.length).toBe(2);
    expect(group.element.children[0]).toBe(f1.element);
    expect(group.element.children[1]).toBe(f2.element);
    expect(group.fields).toEqual([f1, f2]);

    group.destroy();
    expect(group.element.isConnected).toBe(false);
    f1.destroy();
    f2.destroy();
  });

  test("supports horizontal orientation, ariaLabelledBy, custom class, and raw HTMLElement fields", () => {
    const el = document.createElement("div");
    const group = mount(createTextFieldGroup({
      orientation: "horizontal",
      fields: [el],
      ariaLabelledBy: "address-heading",
      class: "custom-a custom-b",
    }));

    expect(group.orientation).toBe("horizontal");
    expect(group.element.classList.contains("mtrl-text-field-group--horizontal")).toBe(true);
    expect(group.element.classList.contains("custom-a")).toBe(true);
    expect(group.element.classList.contains("custom-b")).toBe(true);
    expect(group.element.getAttribute("aria-labelledby")).toBe("address-heading");
    expect(group.element.children[0]).toBe(el);
    group.destroy();
  });
});

describe("createTextFieldGroup rows (two-axis card form, #2064)", () => {
  test("rows wraps fields into row containers in order", () => {
    const card = createTextField({ label: "Credit card number" });
    const mm = createTextField({ label: "MM / YY" });
    const cvc = createTextField({ label: "CVC" });
    const group = mount(createTextFieldGroup({
      fields: [card, mm, cvc],
      rows: [1, 2],
      ariaLabel: "Card",
    }));

    expect(group.rows).toEqual([1, 2]);
    expect(group.element.classList.contains("mtrl-text-field-group--rows")).toBe(true);
    const rows = group.element.children;
    expect(rows.length).toBe(2);
    expect(rows[0]!.classList.contains("mtrl-text-field-group__row")).toBe(true);
    expect(rows[0]!.children[0]).toBe(card.element);
    expect(rows[1]!.children[0]).toBe(mm.element);
    expect(rows[1]!.children[1]).toBe(cvc.element);
    group.destroy();
    card.destroy();
    mm.destroy();
    cvc.destroy();
  });

  test("rows must be positive integers summing to the field count", () => {
    const f = createTextField({ label: "A" });
    expect(() => createTextFieldGroup({ fields: [f], rows: [2] })).toThrow(RangeError);
    expect(() => createTextFieldGroup({ fields: [f], rows: [1.5] })).toThrow(RangeError);
    expect(() => createTextFieldGroup({ fields: [f], rows: [] })).toThrow(RangeError);
    f.destroy();
  });

  test("absent rows keeps the 3.22.0 single-axis behavior", () => {
    const f1 = createTextField({ label: "First" });
    const f2 = createTextField({ label: "Second" });
    const group = mount(createTextFieldGroup({ fields: [f1, f2] }));
    expect(group.rows).toBeUndefined();
    expect(group.element.classList.contains("mtrl-text-field-group--rows")).toBe(false);
    expect(group.element.children.length).toBe(2);
    group.destroy();
    f1.destroy();
    f2.destroy();
  });

  test("rows mark block joins only where a clean field overlaps the adjacent row", async () => {
    const fields = ["A", "B", "C", "D"].map((label) => createTextField({ label }));
    const group = mount(createTextFieldGroup({ fields, rows: [2, 2], ariaLabel: "Grid" }));
    const joins = () => fields.map((field) => ({
      top: field.element.hasAttribute("data-mtrl-rows-top"),
      end: field.element.hasAttribute("data-mtrl-rows-end"),
    }));
    expect(joins()).toEqual([
      { top: false, end: true },
      { top: false, end: true },
      { top: true, end: false },
      { top: true, end: false },
    ]);
    fields[0]!.setError(true, "Required");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(joins()).toEqual([
      { top: false, end: false },
      { top: false, end: true },
      { top: false, end: false },
      { top: true, end: false },
    ]);
    fields[1]!.setError(true, "Required");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(joins().every((join) => !join.top && !join.end)).toBe(true);
    group.destroy();
    expect(fields.every((field) => !field.element.hasAttribute("data-mtrl-rows-top") && !field.element.hasAttribute("data-mtrl-rows-end"))).toBe(true);
  });

  test("a moved field keeps its new group's marks and the old group follows its current rows", async () => {
    const a = createTextField({ label: "A" });
    const b = createTextField({ label: "B" });
    const c = createTextField({ label: "C" });
    const d = createTextField({ label: "D" });
    const e = createTextField({ label: "E" });
    const oldGroup = mount(createTextFieldGroup({ fields: [a, b, c, d], rows: [2, 2] }));
    expect(a.element.hasAttribute("data-mtrl-rows-end")).toBe(true);
    const newGroup = mount(createTextFieldGroup({ fields: [e, a], rows: [1, 1] }));
    const marks = (field: typeof a) => ({
      top: field.element.hasAttribute("data-mtrl-rows-top"),
      end: field.element.hasAttribute("data-mtrl-rows-end"),
    });
    expect(marks(a)).toEqual({ top: true, end: false });
    expect(marks(e)).toEqual({ top: false, end: true });

    // Old sibling error recompute uses the old group's current DOM rows and never touches A.
    b.setError(true, "Required");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(marks(a)).toEqual({ top: true, end: false });
    expect(marks(c)).toEqual({ top: false, end: false });
    expect(marks(d)).toEqual({ top: false, end: false });

    oldGroup.destroy();
    expect(marks(a)).toEqual({ top: true, end: false });
    expect(marks(e)).toEqual({ top: false, end: true });
    expect(marks(b)).toEqual({ top: false, end: false });
    expect(marks(c)).toEqual({ top: false, end: false });
    expect(marks(d)).toEqual({ top: false, end: false });
    newGroup.destroy();
  });
});
