// src/components/segmented-button/segment.ts

import createButton from "../button";
import { SegmentConfig, Segment, SegmentedButtonConfig } from "./types";
import { DEFAULT_CHECKMARK_ICON } from "./constants";
import { setHTML } from "../../core/dom/html";

/**
 * Creates the checkmark a selected text-only segment shows before its label
 * @internal
 */
const createCheckmarkElement = (prefix: string, icon: string): HTMLElement => {
  const checkmark = document.createElement("span");
  checkmark.className = `${prefix}-segmented-button__checkmark`;
  checkmark.setAttribute("aria-hidden", "true");
  setHTML(checkmark, icon);
  return checkmark;
};

/**
 * Creates a segment for the segmented button from the button component.
 *
 * Per Material 3:
 * - Text-only segments show a checkmark before the label when selected
 * - Icon and text segments swap the icon for the checkmark when selected
 * - Icon-only segments keep their icon
 *
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 * @param config - Segment configuration
 * @param container - Container element the segment is appended to
 * @param prefix - Class prefix
 * @param groupDisabled - Whether the entire group is disabled
 * @param options - The group's ripple options
 * @returns Segment object
 */
export const createSegment = (
  config: SegmentConfig,
  container: HTMLElement,
  prefix: string,
  groupDisabled = false,
  options: Pick<SegmentedButtonConfig, "ripple" | "rippleConfig"> = {
    ripple: true,
    rippleConfig: {},
  },
): Segment => {
  const isDisabled = groupDisabled || Boolean(config.disabled);
  const originalIcon = config.icon;
  const hasText = Boolean(config.text);
  const hasIcon = Boolean(originalIcon);
  const isIconOnly = hasIcon && !hasText;
  const isTextOnly = hasText && !hasIcon;
  const checkmarkIcon = config.checkmarkIcon || DEFAULT_CHECKMARK_ICON;
  const value = config.value || config.text || "";
  const selectedClass = `${prefix}-segmented-button__segment--selected`;

  const button = createButton({
    variant: "text",
    text: config.text,
    // Icon and text: the checkmark takes the icon's place while selected.
    icon: hasIcon && !isIconOnly && config.selected ? checkmarkIcon : originalIcon,
    value,
    disabled: isDisabled,
    ripple: options.ripple,
    rippleConfig: options.rippleConfig,
    class: [`${prefix}-segmented-button__segment`, config.class].filter(Boolean).join(" "),
    // The text names a segment that has it; an icon-only one needs a label.
    ariaLabel: config.ariaLabel ?? (isIconOnly ? value : undefined),
  });

  // Text-only segments carry the checkmark before the label; the stylesheet
  // shows it while selected.
  let checkmarkElement: HTMLElement | null = null;
  if (isTextOnly) {
    checkmarkElement = createCheckmarkElement(prefix, checkmarkIcon);
    const textElement = button.element.querySelector(`.${prefix}-button__text`);
    if (textElement) {
      textElement.parentNode?.insertBefore(checkmarkElement, textElement);
    } else {
      button.element.prepend(checkmarkElement);
    }
  }

  let isSelected = Boolean(config.selected);

  const applySelected = (selected: boolean) => {
    button.element.classList.toggle(selectedClass, selected);
    button.element.setAttribute("aria-pressed", selected ? "true" : "false");
    if (hasIcon && hasText) {
      button.setIcon(selected ? checkmarkIcon : originalIcon!);
    }
  };

  button.element.classList.toggle(selectedClass, isSelected);
  button.element.setAttribute("aria-pressed", isSelected ? "true" : "false");

  container.appendChild(button.element);

  return {
    element: button.element,
    value,

    isSelected() {
      return isSelected;
    },

    setSelected(selected: boolean) {
      if (selected === isSelected) return;
      isSelected = selected;
      applySelected(selected);
    },

    isDisabled() {
      return button.isDisabled();
    },

    setDisabled(disabled: boolean) {
      if (disabled) {
        button.disable();
      } else {
        button.enable();
      }
    },

    destroy() {
      checkmarkElement?.remove();
      button.destroy();
    },
  };
};
