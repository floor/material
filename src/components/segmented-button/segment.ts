// src/components/segmented-button/segment.ts

import { createRipple } from "../../core/compose/features/ripple";
import { setHTML } from "../../core/dom/html";
import { SegmentConfig, Segment, SegmentedButtonConfig } from "./types";
import { DEFAULT_CHECKMARK_ICON } from "./constants";

/** A span of the segment, with its BEM element class */
const part = (prefix: string, name: string): HTMLSpanElement => {
  const span = document.createElement("span");
  span.className = `${prefix}-segmented-button__${name}`;
  return span;
};

type SegmentRole = "radio" | "checkbox";

function writeSelectionState(element: HTMLElement, selected: boolean): void {
  const role = element.getAttribute("role");
  element.setAttribute(role === "radio" || role === "checkbox" ? "aria-checked" : "aria-pressed", String(selected));
}

/** Switches the role and selection state without rebuilding the button. */
export function applySegmentSelectionRole(segment: Segment, role?: SegmentRole): void {
  if (role) {
    segment.element.setAttribute("role", role);
    segment.element.removeAttribute("aria-pressed");
  } else {
    segment.element.removeAttribute("role");
    segment.element.removeAttribute("aria-checked");
  }
  writeSelectionState(segment.element, segment.isSelected());
}

/**
 * Creates a segment for the segmented button: a native `<button>` that
 * carries only the segmented button's own classes, so its look never depends
 * on another component's stylesheet.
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
  const originalIcon = config.icon;
  const hasText = Boolean(config.text);
  const hasIcon = Boolean(originalIcon);
  const isIconOnly = hasIcon && !hasText;
  const isTextOnly = hasText && !hasIcon;
  const checkmarkIcon = config.checkmarkIcon || DEFAULT_CHECKMARK_ICON;
  const value = config.value || config.text || "";
  const selectedClass = `${prefix}-segmented-button__segment--selected`;
  let isSelected = Boolean(config.selected);

  const element = document.createElement("button");
  element.type = "button";
  // `__button` keeps the element's `button` part name; `__segment` is styled.
  element.className = [`${prefix}-segmented-button__button`, `${prefix}-segmented-button__segment`, config.class]
    .filter(Boolean)
    .join(" ");
  element.value = value;
  element.disabled = groupDisabled || Boolean(config.disabled);
  // The text names a segment that has it; an icon-only one needs a label.
  const ariaLabel = config.ariaLabel ?? (isIconOnly ? value : undefined);
  if (ariaLabel) element.setAttribute("aria-label", ariaLabel);

  const content = part(prefix, "content");
  // Text-only segments carry the checkmark before the label; the stylesheet
  // shows it while selected and keeps its room either way.
  if (isTextOnly) {
    const checkmark = part(prefix, "checkmark");
    checkmark.setAttribute("aria-hidden", "true");
    setHTML(checkmark, checkmarkIcon);
    content.append(checkmark);
  }
  // Icon and text: the checkmark takes the icon's place while selected.
  let iconElement: HTMLSpanElement | null = null;
  const showIcon = (selected: boolean) => {
    if (iconElement) setHTML(iconElement, selected && hasText ? checkmarkIcon : originalIcon!);
  };
  if (hasIcon) {
    iconElement = part(prefix, "icon");
    iconElement.setAttribute("aria-hidden", "true");
    showIcon(isSelected);
    content.append(iconElement);
  }
  if (hasText) {
    const label = part(prefix, "text");
    label.textContent = config.text!;
    content.append(label);
  }
  element.append(content);

  element.classList.toggle(selectedClass, isSelected);
  writeSelectionState(element, isSelected);

  const ripple = options.ripple === false ? null : createRipple(options.rippleConfig);
  ripple?.mount(element);

  container.appendChild(element);

  return {
    element,
    get value() {
      return element.value;
    },

    isSelected() {
      return isSelected;
    },

    setSelected(selected: boolean) {
      if (selected === isSelected) return;
      isSelected = selected;
      if (element.isConnected) element.setAttribute("data-mtrl-selection-changed", "");
      element.classList.toggle(selectedClass, selected);
      writeSelectionState(element, selected);
      showIcon(selected);
    },

    isDisabled() {
      return element.disabled;
    },

    setDisabled(disabled: boolean) {
      element.disabled = disabled;
    },

    destroy() {
      ripple?.unmount(element);
      element.remove();
    },
  };
};
