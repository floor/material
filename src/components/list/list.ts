// src/components/list/list.ts

import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { withVariant } from "../../core/compose/features/variant";
import { withRenderer, withSelection } from "./features";
import { withAPI } from "./api";
import { PREFIX } from "../../core/config";
import { compat } from "../../compat/hooks";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config";
import { LIST_TONES } from "./tone";
import type { ListComponent, ListConfig, ListItem } from "./types";

/** Keep an explicit choice distinct from the 3.16 appearance default. */
export const setListPadding = (root: HTMLElement, padding: boolean | undefined): void => {
  root.classList.toggle(`${PREFIX}-list--no-padding`, padding === false);
  root.classList.toggle(`${PREFIX}-list--padding`, padding === true);
};

/**
 * Creates a new List component
 *
 * The List component provides a simple way to render static arrays of data
 * with Material item anatomy and built-in selection capabilities.
 *
 * Rows keep 8px at each end. Set `--mtrl-list-padding-inline` for a different
 * inset or `padding: false` to remove it. The 8px above and below stay.
 * Full dividers still span the list. In the 3.16 appearance the rows are
 * flush unless you set `padding: true`.
 *
 * `variant` is the list's style. `'standard'` (the default) is the baseline
 * list: no container, square rows, and a selected row with 16px corners.
 * `'segmented'` is the expressive list: each row paints its own container
 * colour and shape, with a gap between rows; the list itself has no
 * background and no radius.
 *
 * A segmented list reads five custom properties, named as the button's
 * `--mtrl-button-shape` and `--mtrl-button-shape-pressed`:
 * `--mtrl-list-item-shape` (4px at rest), `--mtrl-list-item-shape-outer`
 * (16px, the outer corners of the first and the last row),
 * `--mtrl-list-item-shape-hover` (12px), `--mtrl-list-item-shape-active`
 * (16px focused, pressed or selected) and `--mtrl-list-segmented-gap` (2px
 * between rows). The row colour is `--mtrl-list-item-container-color` in
 * both variants (surface by default; a segmented row is surface too, and
 * `tone: 'surface-container'` keeps the tone segmented rows painted before
 * 3.17.0); set it to `transparent` for rows without their own colour.
 * The list reads these and does not declare them, so set them on the list,
 * on any ancestor, or on the `<m-list>` element.
 *
 * @param config - Configuration options for the list
 * @returns List component instance
 */
const createList = (
  config: Partial<ListConfig<ListItem>> = {},
): ListComponent<ListItem> => {
  try {
    // Process the configuration with defaults
    const baseConfig = createBaseConfig(config);

    // Create the component through functional composition
    const component = pipe(
      createBase,
      withEvents(),
      withElement(getElementConfig(baseConfig)),
      withVariant(baseConfig),
      withRenderer(baseConfig),        // Item rendering
      withSelection(baseConfig),       // Selection capabilities
      withLifecycle(),
      (comp) => withAPI(getApiConfig(comp, baseConfig))(comp) // Apply public API
    )(baseConfig);

    setListPadding(component.element, baseConfig.padding);

    // A segmented row's space is 10dp whatever its lines; `rowSpacing: 'lines'`
    // keeps the row's earlier space, through one class on the list.
    if (baseConfig.rowSpacing === 'lines') {
      component.element.classList.add(`${PREFIX}-list--row-spacing-lines`);
    }
    // A segmented list's rows are surface; `tone: 'surface-container'` keeps
    // the tone they painted before 3.17.0, through one class on the list.
    if (baseConfig.tone === LIST_TONES.SURFACE_CONTAINER) {
      component.element.classList.add(`${PREFIX}-list--tone-surface-container`);
    }

    compat?.list(component.element, baseConfig.tone, baseConfig.rowSpacing);

    return component;
  } catch (error) {
    console.error("List creation error:", error);
    throw new Error(`Failed to create list: ${(error as Error).message}`);
  }
};

export default createList;