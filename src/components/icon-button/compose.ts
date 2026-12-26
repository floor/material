// src/components/icon-button/compose.ts

import { pipe } from '../../core/compose/pipe';
import { createBase, withElement } from '../../core/compose/component';
import { withEvents } from '../../core/compose/features/events';
import { withIcon } from '../../core/compose/features/icon';
import { withVariant } from '../../core/compose/features/variant';
import { withSize } from '../../core/compose/features/size';
import { withRipple } from '../../core/compose/features/ripple';
import { withDisabled } from '../../core/compose/features/disabled';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import type { CleanupScope } from '../../core/compose/cleanup';
import { withToggle } from './features/toggle';
import { withAPI } from './api';
import { IconButtonConfig, IconButtonComponent } from './types';
import { createBaseConfig, getElementConfig, getApiConfig } from './config';

/**
 * Where createIconButton installs its tooltip binder. A caller that never
 * shows a tooltip passes nothing, so tooltip/label stays out of its graph.
 */
type TooltipStep = (
  component: { element: HTMLElement; resources?: CleanupScope },
  baseConfig: IconButtonConfig,
) => ((label: string) => void) | undefined;

/**
 * Builds an icon button without deciding whether a tooltip is reachable.
 * The step runs where createIconButton runs it: when the API is installed.
 */
export const composeIconButton = (
  config: IconButtonConfig,
  tooltip: TooltipStep = () => undefined,
): IconButtonComponent => {
  const baseConfig = createBaseConfig(config);

  try {
    const iconButton = pipe(
      createBase,
      withEvents(),
      withElement(getElementConfig(baseConfig)),
      withVariant(baseConfig),
      withSize(baseConfig),
      withIcon(baseConfig),
      withDisabled(baseConfig),
      withToggle(baseConfig),
      withRipple(baseConfig),
      withLifecycle(),
      // Add width class if specified and not default
      (component) => {
        if (baseConfig.width && baseConfig.width !== 'default' && component.element) {
          const className = `${baseConfig.prefix}-${baseConfig.componentName}--${baseConfig.width}`;
          component.element.classList.add(className);
        }
        return component;
      },
      (comp) => withAPI(getApiConfig(comp), tooltip(comp, baseConfig))(comp)
    )(baseConfig);

    return iconButton;
  } catch (error) {
    console.error('IconButton creation error:', error);
    throw new Error(`Failed to create icon button: ${(error as Error).message}`);
  }
};
