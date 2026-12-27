// SelectComponent publicly exposes `textField: TextFieldComponent`; its
// optional text-field features stay reachable through that API on both the
// factory and the custom element.
import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import type { TextFieldComponent } from "../../../src/components/text-field/types";
import type { SelectComponent } from "../../../src/components/select/types";
import createSelect from "../../../src/components/select";
import { defineSelect, type SelectElement } from "../../../src/elements/select";
import { registerStyles } from "../../../src/elements/styles";
import { installGlobals } from "../../dom-globals";

const SVG = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

const setup = () => {
  const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
  const w = dom.window;
  const restore = installGlobals({
    window: w, document: w.document, customElements: w.customElements,
    HTMLElement: w.HTMLElement, HTMLInputElement: w.HTMLInputElement,
    HTMLButtonElement: w.HTMLButtonElement, Element: w.Element, Node: w.Node,
    Event: w.Event, MouseEvent: w.MouseEvent, KeyboardEvent: w.KeyboardEvent,
    CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: () => {},
    ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
  });
  return { dom, w, restore };
};

const options = [{ id: "apple", text: "Apple" }, { id: "banana", text: "Banana" }];

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const assertReachable = async (field: TextFieldComponent): Promise<void> => {
  const root = field.element;

  expect(field.setLeadingIcon(SVG)).toBe(field);
  expect(field.leadingIcon).not.toBeNull();
  expect(field.leadingIcon!.tagName).toBe("SPAN");
  expect(field.leadingIcon!.classList.contains("mtrl-text-field__leading-icon")).toBe(true);
  expect(field.leadingIcon!.getAttribute("aria-hidden")).toBe("true");
  expect(field.leadingIcon!.querySelector("svg")).not.toBeNull();
  expect(root.classList.contains("mtrl-text-field--with-leading-icon")).toBe(true);
  expect(field.input.classList.contains("mtrl-text-field__input--with-leading-icon")).toBe(true);
  expect(field.removeLeadingIcon()).toBe(field);
  expect(field.leadingIcon).toBeNull();
  expect(root.classList.contains("mtrl-text-field--with-leading-icon")).toBe(false);
  expect(field.input.classList.contains("mtrl-text-field__input--with-leading-icon")).toBe(false);

  expect(field.setPrefixText("$")).toBe(field);
  expect(field.prefixTextElement).not.toBeNull();
  expect(field.prefixTextElement!.classList.contains("mtrl-text-field__prefix")).toBe(true);
  expect(field.prefixTextElement!.textContent).toBe("$");
  expect(root.classList.contains("mtrl-text-field--with-prefix")).toBe(true);
  expect(field.removePrefixText()).toBe(field);
  expect(field.prefixTextElement).toBeNull();
  expect(root.classList.contains("mtrl-text-field--with-prefix")).toBe(false);

  expect(field.setSuffixText("USD")).toBe(field);
  expect(field.suffixTextElement).not.toBeNull();
  expect(field.suffixTextElement!.classList.contains("mtrl-text-field__suffix")).toBe(true);
  expect(field.suffixTextElement!.textContent).toBe("USD");
  expect(root.classList.contains("mtrl-text-field--with-suffix")).toBe(true);
  expect(field.removeSuffixText()).toBe(field);
  expect(field.suffixTextElement).toBeNull();
  expect(root.classList.contains("mtrl-text-field--with-suffix")).toBe(false);

  expect(field.setSupportingText("Helper")).toBe(field);
  expect(field.supportingTextElement).not.toBeNull();
  expect(field.supportingTextElement!.classList.contains("mtrl-text-field__helper")).toBe(true);
  expect(field.supportingTextElement!.textContent).toBe("Helper");
  expect(field.supportingTextElement!.getAttribute("aria-live")).toBe("polite");
  expect(field.input.getAttribute("aria-describedby")).toBe(field.supportingTextElement!.id);
  field.setSupportingText("Bad", true);
  expect(field.supportingTextElement!.classList.contains("mtrl-text-field__helper--error")).toBe(true);
  expect(field.supportingTextElement!.getAttribute("role")).toBe("alert");
  expect(field.removeSupportingText()).toBe(field);
  expect(field.supportingTextElement).toBeNull();
  expect(field.input.getAttribute("aria-describedby")).toBeNull();

  // The configured trailing dropdown is live; replacing it with a labelled
  // icon button and removing it follow the text-field's own element rules.
  expect(field.trailingIcon).not.toBeNull();
  expect(field.setTrailingIcon(SVG, "More", { status: "ok" })).toBe(field);
  expect(field.trailingIcon!.tagName).toBe("BUTTON");
  expect(field.trailingIcon!.getAttribute("type")).toBe("button");
  expect(field.trailingIcon!.getAttribute("aria-label")).toBe("More");
  expect(field.trailingIcon!.classList.contains("mtrl-text-field__trailing-icon--button")).toBe(true);
  expect(field.trailingIcon!.querySelector("svg")).not.toBeNull();
  expect(field.removeTrailingIcon()).toBe(field);
  expect(field.trailingIcon).toBeNull();
  expect(root.classList.contains("mtrl-text-field--with-trailing-icon")).toBe(false);

  // The character counter follows the input's maxlength attribute, which the
  // public setAttribute/removeAttribute methods write.
  expect(field.setAttribute("maxlength", "5")).toBe(field);
  await tick();
  const counter = root.querySelector<HTMLElement>(".mtrl-text-field__counter");
  expect(counter).not.toBeNull();
  expect(counter!.textContent).toBe("0/5");
  expect(counter!.getAttribute("role")).toBe("note");
  expect(counter!.getAttribute("aria-label")).toBe("Character count, 0 of 5 characters entered");
  expect(field.input.getAttribute("aria-describedby")).toBe(counter!.id);
  expect(field.removeAttribute("maxlength")).toBe(field);
  await tick();
  expect(root.querySelector(".mtrl-text-field__counter")).toBeNull();
  expect(field.input.getAttribute("aria-describedby")).toBeNull();
};

describe("select.textField optional method surface", () => {
  test("factory select exposes leading icon, prefix, suffix, supporting text, trailing icon and counter", async () => {
    const { dom, w, restore } = setup();
    try {
      const select = createSelect({ label: "Fruit", options });
      w.document.body.appendChild(select.element);
      await assertReachable(select.textField);
      select.destroy();
    } finally {
      restore();
      dom.window.close();
    }
  });

  test("select element exposes the same optional methods through its component", async () => {
    const { dom, w, restore } = setup();
    try {
      Object.defineProperty(w.HTMLElement.prototype, "attachInternals", { value: undefined });
      registerStyles({ "text-field": "", menu: "", select: "", ripple: "" });
      defineSelect();
      const host = w.document.createElement("m-select") as SelectElement;
      host.setAttribute("label", "Fruit");
      const option = w.document.createElement("m-select-option");
      option.setAttribute("value", "apple");
      option.textContent = "Apple";
      host.append(option);
      w.document.body.append(host);
      try {
        const component = (host as unknown as { component: SelectComponent }).component;
        await assertReachable(component.textField);
      } finally {
        host.remove();
        await Promise.resolve();
      }
    } finally {
      restore();
      dom.window.close();
    }
  });
});
