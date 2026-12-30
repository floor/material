// src/components/list/config.ts

import type { EventCallback } from "../../core/state/emitter";

import {
  createComponentConfig,
  createElementConfig as coreCreateElementConfig,
} from "../../core/config/component";
import { getComponentDefaults } from "../../core/config/global";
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

const isSelectionMode = (value: unknown): value is ListSelectionMode =>
  value === "none" || value === "single" || value === "multiple" || value === "action";

/**
 * Resolves the effective list selection mode with precedence:
 * 1. instance `config.selection`
 * 2. instance `config.trackSelection` / `config.multiSelect`
 * 3. app default `selection` from `setComponentDefaults("list", ...)`
 * 4. default booleans (`trackSelection` / `multiSelect`, defaulting to `"single"`)
 */
export const resolveListSelectionMode = (
  config: Partial<ListConfig<ListItem>> = {},
  defaults: Partial<ListConfig<ListItem>> = (getComponentDefaults("list") ?? {}) as Partial<ListConfig<ListItem>>,
): ListSelectionMode => {
  if (isSelectionMode(config.selection)) return config.selection;
  if (config.trackSelection !== undefined || config.multiSelect !== undefined) {
    if (isSelectionMode(defaults.selection)) {
      if (config.trackSelection === false) return "none";
      if (config.multiSelect === true) return "multiple";
      if (config.multiSelect === false) return "single";
      return defaults.multiSelect ? "multiple" : "single";
    }
    const effectiveTrack = config.trackSelection ?? defaults.trackSelection ?? true;
    const effectiveMulti = config.multiSelect ?? defaults.multiSelect ?? false;
    return effectiveTrack === false ? "none" : effectiveMulti ? "multiple" : "single";
  }
  if (isSelectionMode(defaults.selection)) return defaults.selection;
  if (defaults.trackSelection === false) return "none";
  if (defaults.multiSelect) return "multiple";
  return "single";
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
  const selection = resolveListSelectionMode(config);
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
