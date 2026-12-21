// src/components/tooltip/tooltip.ts
import { PREFIX } from '../../core/config';
import { pipe } from '../../core/compose/pipe';
import { createBase, withElement } from '../../core/compose/component';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import { withAPI } from './api';
import { TooltipConfig, TooltipComponent } from './types';
import { createBaseConfig, getElementConfig, getApiConfig } from './config';

/**
 * Creates a unique ID for the tooltip
 * @returns {string} Unique ID
 */
const createTooltipId = (): string => {
  return `${PREFIX}-tooltip-${Math.random().toString(36).substring(2, 9)}`;
};

/**
 * Creates a new Tooltip component
 * @param {TooltipConfig} config - Tooltip configuration object
 * @returns {TooltipComponent} Tooltip component instance
 */
const createTooltipComponent = (config: TooltipConfig, labelOnly = false): TooltipComponent => {
  const baseConfig = createBaseConfig(config);

  try {
    // Create the tooltip element
    const tooltip = pipe(
      createBase,
      withElement(getElementConfig(baseConfig)),
      withLifecycle(),
      comp => withAPI(getApiConfig(comp), labelOnly)(comp)
    )(baseConfig);
    
    // Generate a unique ID
    tooltip.element.id = createTooltipId();
    
    // Set target if provided
    if (baseConfig.target) {
      tooltip.setTarget(baseConfig.target);
    }
    
    // Set text (or structured rich content) if provided
    if (baseConfig.text || baseConfig.subhead || baseConfig.actions?.length) {
      tooltip.setText(baseConfig.text ?? '');
    }
    
    // Show tooltip if initially visible
    if (baseConfig.visible) {
      tooltip.show(true);
    }

    return tooltip;
  } catch (error) {
    console.error('Tooltip creation error:', error);
    throw new Error(`Failed to create tooltip: ${(error as Error).message}`);
  }
};

const createTooltip = (config: TooltipConfig = {}): TooltipComponent => createTooltipComponent(config);

/** The trigger already uses this text as its accessible name. */
export const createLabelTooltip = (target: HTMLElement, text: string): TooltipComponent =>
  createTooltipComponent({ target, text, variant: "plain", layer: "top" }, true);

export default createTooltip;