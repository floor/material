// src/components/tooltip/action.ts
import { createBaseConfig, getElementConfig } from "../button/config";
import { DEFAULT_RIPPLE_CONFIG } from "../button/constants";
import { createRipple } from "../../core/compose/features/ripple";
import { createElement } from "../../core/dom/create";
import type { TooltipAction } from "./types";

export interface BuiltTooltipAction {
  element: HTMLElement;
  destroy: () => void;
}

export type TooltipActionBuilder = (
  action: TooltipAction,
  prefix: string,
  baseClass: string,
  doc: Document,
) => BuiltTooltipAction;

/**
 * Draws a rich tooltip action as a Button-styled `<button>` or `<a href>`,
 * with Button's resolved element config, text size and shape, its text span
 * and its ripple. Built here directly so a plain tooltip never ships Button's
 * API, toggle, icon or text composition for an action element that exposes no
 * Button API.
 */
export const createTooltipAction: TooltipActionBuilder = (
  action,
  prefix,
  baseClass,
  doc,
) => {
  const actionClass = `${baseClass}__action`;
  const isLink = Boolean(action.href);
  let resolved = createBaseConfig({ variant: "text", prefix });
  let element: HTMLElement;
  if (isLink) {
    const anchor = doc.createElement("a");
    anchor.href = action.href!;
    anchor.className = `${prefix}-button ${prefix}-button--text ${prefix}-button--${resolved.size} ${prefix}-button--${resolved.shape} ${actionClass}`;
    const label = doc.createElement("span");
    label.className = `${prefix}-button__text`;
    label.textContent = action.label;
    anchor.appendChild(label);
    element = anchor;
  } else {
    resolved = createBaseConfig({ text: action.label, variant: "text", prefix, class: actionClass });
    const config = getElementConfig(resolved);
    const componentClass = `${resolved.prefix}-${resolved.componentName}`;
    const configClassNames = Array.isArray(config.className)
      ? config.className
      : config.className ? [config.className] : [];
    const button = createElement({
      tag: "button",
      className: [componentClass, ...configClassNames].filter((name): name is string => Boolean(name)),
      attributes: config.attributes || {},
      id: config.id,
      name: config.name,
      title: config.title,
      tabIndex: config.tabIndex,
      style: config.style,
      data: config.data,
      role: config.role,
      ariaLabel: config.ariaLabel,
      ariaDescribedBy: config.ariaDescribedBy,
      ariaLabelledBy: config.ariaLabelledBy,
      ariaHidden: config.ariaHidden,
      forwardEvents: config.forwardEvents || {},
    }) as HTMLButtonElement;
    if (resolved.variant) button.classList.add(`${componentClass}--${resolved.variant}`);
    if (resolved.size) button.classList.add(`${componentClass}--${resolved.size}`);
    if (resolved.text) {
      const label = doc.createElement("span");
      label.className = `${componentClass}__text`;
      label.textContent = action.label;
      button.appendChild(label);
    }
    if (resolved.disabled) {
      button.classList.add(`${componentClass}--disabled`);
      button.setAttribute("disabled", "true");
    }
    element = button;
  }

  // Next's behaviour: button actions follow the resolved Button ripple and
  // rippleConfig; link actions always mount the default ripple.
  const ripple = isLink
    ? createRipple({ duration: DEFAULT_RIPPLE_CONFIG.DURATION })
    : resolved.ripple ? createRipple(resolved.rippleConfig) : undefined;
  ripple?.mount(element);
  if (!isLink && resolved.shape) {
    element.classList.add(`${resolved.prefix}-${resolved.componentName}--${resolved.shape}`);
  }

  let handler: EventListener | undefined;
  if (action.onClick) {
    const onClick = action.onClick;
    handler = (event) => onClick(event as MouseEvent);
    element.addEventListener("click", handler);
  }
  return {
    element,
    destroy: () => {
      if (handler) element.removeEventListener("click", handler);
      ripple?.unmount(element);
      // Next's button.destroy() removed the button element; link actions stay
      // in the detached tooltip row as on next.
      if (!isLink) element.remove();
    },
  };
};
