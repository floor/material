// src/components/list/config.ts

import type { EventCallback } from "../../core/state/emitter";

import {
  createComponentConfig,
  createElementConfig as coreCreateElementConfig,
} from "../../core/config/component";
import { LIST_VARIANTS } from "./constants";
import { LIST_TONES } from "./tone";
import type {
  ListConfig,
  ListFeatureHost,
  ListItem,
  ListRenderer,
  ListSelection,
  ListSelectionMode,
  ListTone,
  ListVariant,
} from "./types";

/**
 * Default configuration for the List component
 */
export const defaultConfig: Partial<ListConfig<ListItem>> = {
  variant: LIST_VARIANTS.STANDARD,

  // Static data
  items: [],

  // Behavior settings
  trackSelection: true,
  multiSelect: false,
  animate: false,
};

/**
 * Creates the base configuration for List component
 * @param {ListConfig} config - User provided configuration
 * @returns {Object} Complete configuration with defaults applied
 */
export const createBaseConfig = (
  config: Partial<ListConfig<ListItem>> = {}
): ListConfig<ListItem> => {
  if (config.items !== undefined && !Array.isArray(config.items)) {
    throw new TypeError("List items must be an array");
  }

  // `items` is optional on ListConfig and required by both features, and the
  // merge always supplies it because defaultConfig sets `items: []`. Written
  // as a fallback rather than an assertion, so the invariant is made true here
  // instead of asserted about code somewhere else.
  const merged = createComponentConfig(defaultConfig, config, "list");
  // An unknown variant is the default.
  const variant = Object.values(LIST_VARIANTS).includes(merged.variant as ListVariant)
    ? (merged.variant as ListVariant)
    : LIST_VARIANTS.STANDARD;
  const rowSpacing = merged.rowSpacing === 'lines' || merged.rowSpacing === 'uniform'
    ? merged.rowSpacing : undefined;
  // An omitted or invalid tone falls back to the current appearance.
  const tone = Object.values(LIST_TONES).includes(merged.tone as ListTone)
    ? (merged.tone as ListTone)
    : undefined;
  // When `selection` is given, it wins over `trackSelection` and `multiSelect`.
  const selection: ListSelectionMode =
    config.selection === "none" ||
    config.selection === "single" ||
    config.selection === "multiple" ||
    config.selection === "action"
      ? config.selection
      : merged.trackSelection === false
        ? "none"
        : merged.multiSelect
          ? "multiple"
          : "single";
  const trackSelection = selection === "single" || selection === "multiple";
  const multiSelect = selection === "multiple";
  return { ...merged, variant, rowSpacing, tone, selection, trackSelection, multiSelect, items: merged.items ?? [] };
};

/**
 * Generates element configuration for the List component
 * @param {Object} config - List configuration
 * @returns {Object} Element configuration object for withElement
 */
export const getElementConfig = (config: ListConfig<ListItem>) => {
  // role="list" and aria-label live on .mtrl-list__content (set by withRenderer),
  // which directly owns the role="listitem" rows with no presentation wrapper.
  return coreCreateElementConfig(config, {
    tag: "div",
    forwardEvents: {
      scroll: true,
      keydown: true,
    },
  });
};

/**
 * Creates API configuration for the List component
 * @param {Object} component - Component with list features
 * @param {Object} config - Base configuration
 * @returns {Object} API configuration object
 */
export const getApiConfig = (
  // `list` and `lifecycle` are required, not optional as they are on
  // ListFeatureHost: withRenderer and withLifecycle both run before this in
  // the pipe, so by the time an API config is built they are there.
  component: ListFeatureHost &
    ListSelection & {
      list: ListRenderer;
      lifecycle: { destroy: () => void };
      on: (event: string, handler: EventCallback) => unknown;
      off: (event: string, handler: EventCallback) => unknown;
    },
  config: ListConfig<ListItem>
) => ({
  list: {
    refresh: component.list?.refresh,
    getItems: component.list?.getItems,
    getAllItems: component.list?.getAllItems,
    getVisibleItems: component.list?.getVisibleItems,
    scrollToItem: component.list?.scrollToItem,
    scrollToIndex: component.list?.scrollToIndex,
    isLoading: () => false, // Simple lists are never loading
    hasNextPage: () => false, // Simple lists don't paginate
  },
  selection: {
    getSelectedItems: component.getSelectedItems,
    getSelectedItemIds: component.getSelectedItemIds,
    isItemSelected: component.isItemSelected,
    selectItem: component.selectItem,
    deselectItem: component.deselectItem,
    clearSelection: component.clearSelection,
    setSelection: component.setSelection,
  },
  events: {
    on: component.on,
    off: component.off,
  },
  lifecycle: {
    destroy: component.lifecycle.destroy,
  },
  config: {
    animate: config?.animate,
  },
});

export default defaultConfig;
