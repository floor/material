// Shared assertions for the select.textField optional method surface, used by
// the factory test and the single file that owns the m-select element.
import { expect } from "bun:test";
import type { TextFieldComponent } from "../../../src/components/text-field/types";

export const SVG = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

export const assertReachable = async (field: TextFieldComponent): Promise<void> => {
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
