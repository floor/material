// src/components/progress/progress.ts

import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withVariant } from "../../core/compose/features/variant";
import { withDisabled } from "../../core/compose/features/disabled";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { withCanvas } from "./features/canvas";
import { withState } from "./features/state";
import { withAPI } from "./api";
import { ProgressConfig, ProgressComponent } from "./types";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config";

/**
 * Creates a new Progress component using canvas rendering
 *
 * A wavy indicator reads five custom properties, named as the loading
 * indicator's `--mtrl-loading-indicator-size`:
 * `--mtrl-progress-wave-wavelength` (the determinate wavelength, 40px linear,
 * 15px circular at 40px and growing with the size),
 * `--mtrl-progress-wave-indeterminate-wavelength` (20px, linear only; the
 * circular indicator keeps one wavelength), `--mtrl-progress-wave-amplitude`
 * (the crest height, 3px linear at the 4px thickness and growing with it,
 * 1.6px circular at 40px and growing with the size), `--mtrl-progress-wave-speed`
 * (in wavelengths per second, 1) and `--mtrl-progress-wave-power` (the wave
 * shape, a sine raised to this power: 0.8; lower rounds the crests, 1 is a
 * plain sine, higher sharpens them). Lengths are in px as drawn: a set
 * length replaces the scaled default and no longer follows the thickness or
 * the size, and a linear indicator grows to the track plus twice the
 * amplitude. The stylesheet does not declare them, so unset they keep the
 * defaults; set them on the indicator or any ancestor. They are read once the
 * indicator is in a document and again when the theme changes, not per frame.
 *
 * @param {ProgressConfig} config - Progress configuration object
 * @returns {ProgressComponent} Progress component instance
 *
 * @example
 * ```ts
 * // Create a linear determinate progress bar
 * const progress = createProgress({
 *   variant: 'linear',
 *   value: 42,
 *   showLabel: true
 * });
 *
 * // Create an indeterminate circular progress
 * const loader = createProgress({
 *   variant: 'circular',
 *   indeterminate: true
 * });
 * ```
 */
const createProgress = (config: ProgressConfig = {}): ProgressComponent => {
  // Create base configuration
  const baseConfig = createBaseConfig(config);

  try {
    // Create the component with the pipe pattern using canvas instead of complex DOM
    const component = pipe(
      createBase,
      withEvents(),
      withElement(getElementConfig(baseConfig)), // Simple container element
      withVariant(baseConfig), // Add variant classes
      withDisabled(baseConfig), // Add disabled state
      withState(baseConfig), // Add state management first
      // The lifecycle goes before the canvas so that destroying the component
      // takes the element off the page as well as stopping the animation
      withLifecycle(),
      withCanvas(baseConfig), // Add canvas rendering after state
      (comp) => {
        // Add API after both state and canvas
        return withAPI(getApiConfig(comp))(comp);
      }
    )(baseConfig);

    return component;
  } catch (error) {
    console.error("Progress creation error:", error);
    throw new Error(`Failed to create progress: ${(error as Error).message}`);
  }
};

export default createProgress;
