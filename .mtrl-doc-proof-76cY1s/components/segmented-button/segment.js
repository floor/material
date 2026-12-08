import { createRipple } from "../../core/compose/features/ripple.js";
import { setHTML } from "../../core/dom/html.js";
import { DEFAULT_CHECKMARK_ICON } from "./constants.js";
const part = (prefix, name) => {
    const span = document.createElement("span");
    span.className = `${prefix}-segmented-button__${name}`;
    return span;
};
export const createSegment = (config, container, prefix, groupDisabled = false, options = {
    ripple: true,
    rippleConfig: {},
}) => {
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
    element.className = [`${prefix}-segmented-button__button`, `${prefix}-segmented-button__segment`, config.class]
        .filter(Boolean)
        .join(" ");
    element.value = value;
    element.disabled = groupDisabled || Boolean(config.disabled);
    const ariaLabel = config.ariaLabel ?? (isIconOnly ? value : undefined);
    if (ariaLabel)
        element.setAttribute("aria-label", ariaLabel);
    const content = part(prefix, "content");
    if (isTextOnly) {
        const checkmark = part(prefix, "checkmark");
        checkmark.setAttribute("aria-hidden", "true");
        setHTML(checkmark, checkmarkIcon);
        content.append(checkmark);
    }
    let iconElement = null;
    const showIcon = (selected) => {
        if (iconElement)
            setHTML(iconElement, selected && hasText ? checkmarkIcon : originalIcon);
    };
    if (hasIcon) {
        iconElement = part(prefix, "icon");
        iconElement.setAttribute("aria-hidden", "true");
        showIcon(isSelected);
        content.append(iconElement);
    }
    if (hasText) {
        const label = part(prefix, "text");
        label.textContent = config.text;
        content.append(label);
    }
    element.append(content);
    element.classList.toggle(selectedClass, isSelected);
    element.setAttribute("aria-pressed", isSelected ? "true" : "false");
    const ripple = options.ripple === false ? null : createRipple(options.rippleConfig);
    ripple?.mount(element);
    container.appendChild(element);
    return {
        element,
        value,
        isSelected() {
            return isSelected;
        },
        setSelected(selected) {
            if (selected === isSelected)
                return;
            isSelected = selected;
            if (element.isConnected)
                element.setAttribute("data-mtrl-selection-changed", "");
            element.classList.toggle(selectedClass, selected);
            element.setAttribute("aria-pressed", selected ? "true" : "false");
            showIcon(selected);
        },
        isDisabled() {
            return element.disabled;
        },
        setDisabled(disabled) {
            element.disabled = disabled;
        },
        destroy() {
            ripple?.unmount(element);
            element.remove();
        },
    };
};
