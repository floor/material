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
