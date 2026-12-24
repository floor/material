// src/components/tooltip/action.ts
import { composeButton } from "../button/compose";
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
 * Draws a rich tooltip action with the library's text Button (for button
 * actions) or a real `<a href>` carrying Button's text classes and ripple
 * (for link actions, without adding a public `href` option to Button).
 *
 * Uses `composeButton` directly so rich tooltips do not pull Button's
 * optional progress chunk.
 */
export const createTooltipAction: TooltipActionBuilder = (
  action,
  prefix,
  baseClass,
  doc,
) => {
  const actionClass = `${baseClass}__action`;
  if (!action.href) {
    const button = composeButton({
      text: action.label,
      variant: "text",
      prefix,
      class: actionClass,
    });
    let handler: EventListener | undefined;
    if (action.onClick) {
      const onClick = action.onClick;
      handler = (event) => onClick(event as MouseEvent);
      button.element.addEventListener("click", handler);
    }
    return {
      element: button.element,
      destroy: () => {
        if (handler) button.element.removeEventListener("click", handler);
        button.destroy();
      },
    };
  }

  const resolved = createBaseConfig({ variant: "text", prefix });
  const anchor = doc.createElement("a");
  anchor.href = action.href;
  anchor.className = `${prefix}-button ${prefix}-button--text ${prefix}-button--${resolved.size} ${prefix}-button--${resolved.shape} ${actionClass}`;
  const label = doc.createElement("span");
  label.className = `${prefix}-button__text`;
  label.textContent = action.label;
  anchor.appendChild(label);

  const ripple = createRipple({ duration: DEFAULT_RIPPLE_CONFIG.DURATION });
  ripple.mount(anchor);

  let handler: EventListener | undefined;
  if (action.onClick) {
    const onClick = action.onClick;
    handler = (event) => onClick(event as MouseEvent);
    anchor.addEventListener("click", handler);
  }
  return {
    element: anchor,
    destroy: () => {
      if (handler) anchor.removeEventListener("click", handler);
      ripple.unmount(anchor);
    },
  };
};
