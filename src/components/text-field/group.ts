// src/components/text-field/group.ts
import { PREFIX } from "../../core/config";
import type {
  TextFieldGroupComponent,
  TextFieldGroupConfig,
  TextFieldGroupField,
  TextFieldGroupOrientation,
} from "./types";

const fieldElement = (item: TextFieldGroupField): HTMLElement =>
  item instanceof HTMLElement ? item : item.element;

const COMPONENT = "text-field-group";

/**
 * Creates a connected group of text fields (M3 Expressive connected text fields).
 *
 * Fields stack by default, the arrangement Material shows for connected fields;
 * `orientation: "horizontal"` connects them side by side.
 *
 * Outer corners stay 16dp (`large`), inner connected corners tighten to 4dp
 * (`extra-small`) with a 2dp gap, and a field showing an error disconnects so
 * the corners on both sides of the break return to 16dp until the error clears.
 */
export function createTextFieldGroup(config: TextFieldGroupConfig = {}): TextFieldGroupComponent {
  const prefix = config.prefix ?? PREFIX;
  const orientation: TextFieldGroupOrientation = config.orientation === "horizontal" ? "horizontal" : "vertical";
  const baseClass = `${prefix}-${COMPONENT}`;

  const element = document.createElement("div");
  element.setAttribute("role", "group");
  element.className = `${baseClass} ${baseClass}--${orientation}`;
  if (config.class) {
    for (const token of config.class.split(/\s+/)) {
      if (token) element.classList.add(token);
    }
  }
  if (config.ariaLabel) element.setAttribute("aria-label", config.ariaLabel);
  if (config.ariaLabelledBy) element.setAttribute("aria-labelledby", config.ariaLabelledBy);

  const fields = config.fields ? [...config.fields] : [];
  for (const field of fields) {
    element.appendChild(fieldElement(field));
  }

  return {
    element,
    orientation,
    fields,
    destroy: () => {
      element.remove();
    },
  };
}

export default createTextFieldGroup;
