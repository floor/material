// test/core/compose/features/textlabel.test.ts
import { describe, test, expect, beforeEach } from "bun:test";
import { withTextLabel } from "../../../../src/core/compose/features/textlabel";
import { PREFIX } from "../../../../src/core/config";
import "../../../setup"; // Import the jsdom setup

describe("withTextLabel", () => {
  let component;

  beforeEach(() => {
    document.body.innerHTML = "";
    component = {
      element: document.createElement("div"),
      componentName: "checkbox",
      getClass: (name) => `${PREFIX}-${name}`,
    };
  });

  test("keeps late label API without DOM node for checkbox/switch, and returns early for other components", () => {
    const enhanced = withTextLabel({ prefix: PREFIX, componentName: "checkbox" })(component);
    expect(enhanced.label).toBeDefined();
    expect(enhanced.label.getElement()).toBeNull();
    expect(component.element.querySelector("label")).toBeNull();

    enhanced.label.setText("Late Label");
    const created = component.element.querySelector("label");
    expect(created).not.toBeNull();
    expect(created.textContent).toBe("Late Label");
    expect(enhanced.label.getElement()).toBe(created);

    const sliderComponent = {
      element: document.createElement("div"),
      componentName: "slider",
      getClass: (name) => `${PREFIX}-${name}`,
    };
    const enhancedSlider = withTextLabel({ prefix: PREFIX, componentName: "slider" })(sliderComponent as any);
    expect(enhancedSlider.label).toBeUndefined();
    expect(sliderComponent.element.querySelector("label")).toBeNull();
  });

  test("handles prefixes with CSS syntax characters without throwing in content lookup", () => {
    const prefix = "tenant:x";
    const root = document.createElement("div");
    const content = document.createElement("div");
    content.className = `${prefix}-switch__content`;
    const helper = document.createElement("div");
    helper.className = `${prefix}-switch__helper`;
    content.appendChild(helper);
    root.appendChild(content);

    const enhanced = withTextLabel({ prefix, componentName: "switch" })({
      element: root,
      componentName: "switch",
      getClass: (name) => `${prefix}-${name}`,
    } as any);

    expect(() => enhanced.label.setText("Alerts")).not.toThrow();
    expect(content.firstElementChild?.tagName).toBe("LABEL");
    expect(content.firstElementChild?.textContent).toBe("Alerts");
    expect(content.lastElementChild).toBe(helper);
  });

  test("should add label element with text if label is provided", () => {
    const config = {
      prefix: PREFIX,
      componentName: "checkbox",
      label: "Test Label",
    };

    const enhanced = withTextLabel(config)(component);

    expect(enhanced.label).toBeDefined();

    const labelElement = component.element.querySelector("label");
    expect(labelElement).not.toBeNull();
    expect(labelElement.textContent).toBe("Test Label");
    expect(labelElement.className).toBe(
      `${PREFIX}-checkbox__label ${PREFIX}-checkbox__label--start`,
    );
  });

  test("should position label at start by default", () => {
    const config = {
      prefix: PREFIX,
      componentName: "checkbox",
      label: "Test Label",
    };

    const enhanced = withTextLabel(config)(component);

    // Label should be the first child
    expect(component.element.firstChild.tagName).toBe("LABEL");
    expect(
      component.element.classList.contains(`${PREFIX}-checkbox--label-start`),
    ).toBe(true);
  });

  test("should position label at end when specified", () => {
    const config = {
      prefix: PREFIX,
      componentName: "checkbox",
      label: "Test Label",
      labelPosition: "end" as const,
    };

    const enhanced = withTextLabel(config)(component);

    // Label should be the last child
    expect(component.element.lastChild.tagName).toBe("LABEL");
    expect(
      component.element.classList.contains(`${PREFIX}-checkbox--label-end`),
    ).toBe(true);
  });

  test("label API should work correctly", () => {
    const config = {
      prefix: PREFIX,
      componentName: "checkbox",
      label: "Initial Label",
    };

    const enhanced = withTextLabel(config)(component);

    // Test setText method
    enhanced.label.setText("Updated Label");
    expect(enhanced.label.getText()).toBe("Updated Label");

    const labelElement = component.element.querySelector("label");
    expect(labelElement.textContent).toBe("Updated Label");

    // Test getElement method
    expect(enhanced.label.getElement()).toBe(labelElement);
  });

  test("should handle special case for slider component", () => {
    // Special case mentioned in the code where slider doesn't get label position class
    const sliderComponent = {
      element: document.createElement("div"),
      componentName: "slider",
      getClass: (name) => `${PREFIX}-${name}`,
    };

    const config = {
      prefix: PREFIX,
      componentName: "slider",
      label: "Slider Label",
      labelPosition: "end" as const,
    };

    const enhanced = withTextLabel(config)(sliderComponent as any);

    // For slider, the labelPosition shouldn't add a class
    expect(
      sliderComponent.element.classList.contains(`${PREFIX}-slider--label-end`),
    ).toBe(false);

    // But the label should still be correctly positioned
    expect((sliderComponent.element.lastChild as Element).tagName).toBe("LABEL");
  });

  test("should place a node given as label inside the label element", () => {
    const input = document.createElement("input");
    input.id = "field";
    const slot = document.createElement("slot");
    slot.textContent = "Fallback";
    const enhanced = withTextLabel({ prefix: PREFIX, componentName: "switch", label: slot })({
      ...component,
      componentName: "switch",
      input,
    });

    const label = component.element.querySelector("label");
    expect(label?.firstChild).toBe(slot);
    expect(label?.htmlFor).toBe("field");
    expect(enhanced.label.getText()).toBe("Fallback");
  });

  test("should keep treating a string label as text, not markup", () => {
    withTextLabel({ prefix: PREFIX, componentName: "checkbox", label: "<b>Wi-Fi</b>" })(component);

    const label = component.element.querySelector("label");
    expect(label?.children.length).toBe(0);
    expect(label?.textContent).toBe("<b>Wi-Fi</b>");
  });
});
