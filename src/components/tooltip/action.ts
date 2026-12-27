// src/components/tooltip/action.ts
import { createBaseConfig } from "../button/config";
import { DEFAULT_RIPPLE_CONFIG } from "../button/constants";
import { createRipple } from "../../core/compose/features/ripple";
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
 * with Button's resolved text size and shape, its text span and its ripple.
 * Built here directly so a plain tooltip never ships Button's API, toggle,
 * icon, text or disabled composition for an action element that exposes no
 * Button API.
 */
export const createTooltipAction: TooltipActionBuilder = (
  action,
  prefix,
  baseClass,
  doc,
) => {
  const actionClass = `${baseClass}__action`;
  const resolved = createBaseConfig({ variant: "text", prefix });
  const element = action.href ? doc.createElement("a") : doc.createElement("button");
  if (action.href) (element as HTMLAnchorElement).href = action.href;
  else (element as HTMLButtonElement).type = resolved.type || "button";
  element.className = `${prefix}-button ${prefix}-button--text ${prefix}-button--${resolved.size} ${prefix}-button--${resolved.shape} ${actionClass}`;
  if (!action.href && resolved.disabled) {
    element.classList.add(`${prefix}-button--disabled`);
    element.setAttribute("disabled", "true");
  }
  const label = doc.createElement("span");
  label.className = `${prefix}-button__text`;
  label.textContent = action.label;
  element.appendChild(label);

  // Next's behaviour: button actions follow the resolved Button ripple and
  // rippleConfig; link actions always mount the default ripple.
  const ripple = action.href
    ? createRipple({ duration: DEFAULT_RIPPLE_CONFIG.DURATION })
    : resolved.ripple ? createRipple(resolved.rippleConfig) : undefined;
  ripple?.mount(element);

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
    },
  };
};
