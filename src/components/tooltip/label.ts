// src/components/tooltip/label.ts
import { PREFIX } from "../../core/config";
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { withAPI } from "./api";
import type { TooltipComponent, TooltipConfig } from "./types";
import { createBaseConfig, getApiConfig, getElementConfig } from "./config";

const createTooltipId = (): string =>
  `${PREFIX}-tooltip-${Math.random().toString(36).substring(2, 9)}`;

/**
 * Label-only plain tooltip used by icon-button on demand. Kept separate from
 * `tooltip.ts` so icon-button's deferred tooltip chunk never pulls Button.
 */
export const createLabelTooltip = (target: HTMLElement, text: string): TooltipComponent => {
  const baseConfig = createBaseConfig({ target, text, variant: "plain", layer: "top" } as TooltipConfig);
  const tooltip = pipe(
    createBase,
    withElement(getElementConfig(baseConfig)),
    withLifecycle(),
    (comp) => withAPI(getApiConfig(comp), true)(comp),
  )(baseConfig);

  tooltip.element.id = createTooltipId();
  if (baseConfig.target) tooltip.setTarget(baseConfig.target);
  if (baseConfig.text) tooltip.setText(baseConfig.text);
  return tooltip;
};
