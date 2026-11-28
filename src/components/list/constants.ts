// src/components/list/constants.ts

/**
 * Default list item configuration
 */
export const LIST_DEFAULTS = {
  /** Default collection name for API-connected lists */
  COLLECTION: 'items',
  /** Default API base URL */
  BASE_URL: 'http://localhost:4000/api',
  /** Default number of items per page */
  PAGE_SIZE: 20,
  /** Default number of extra items to render above/below viewport */
  RENDER_BUFFER_SIZE: 5,
  /** Default item height in pixels */
  ITEM_HEIGHT: 56
} as const;

/**
 * List variants (m3.material.io lists)
 * - STANDARD: the baseline list: no container, square rows, selected row 16px (default)
 * - SEGMENTED: the expressive list: each row paints its own container and
 *   shape, 2px apart
 */
export const LIST_VARIANTS = {
  STANDARD: 'standard',
  SEGMENTED: 'segmented'
} as const;

/**
 * A segmented list row's tone (m3.material.io lists)
 * - SURFACE: the tone ListTokens give a segmented row (default)
 * - SURFACE_CONTAINER: the tone segmented rows painted before 3.17.0
 */
export const LIST_TONES = {
  SURFACE: 'surface',
  SURFACE_CONTAINER: 'surface-container'
} as const;

/**
 * List types for rendering and behavior
 */
export const LIST_TYPES = {
  /** Standard list with no selection */
  DEFAULT: 'default',
  /** List with single-select behavior */
  SINGLE_SELECT: 'single-select',
  /** List with multi-select behavior */
  MULTI_SELECT: 'multi-select'
} as const;

/**
 * List selection modes
 */
export const LIST_SELECTION_MODES = {
  /** No selection allowed */
  NONE: 'none',
  /** Only one item can be selected at a time */
  SINGLE: 'single',
  /** Multiple items can be selected */
  MULTIPLE: 'multiple'
} as const;

/**
 * List events
 */
export const LIST_EVENTS = {
  /** Fired when an item is selected */
  SELECT: 'select',
  /** Fired when items are loaded */
  LOAD: 'load',
  /** Fired when the list is scrolled */
  SCROLL: 'scroll'
} as const;

/**
 * Scroll position options for scrollToItem method
 */
export const LIST_SCROLL_POSITIONS = {
  /** Align item at the top of viewport */
  START: 'start',
  /** Center item in the viewport */
  CENTER: 'center',
  /** Align item at the bottom of viewport */
  END: 'end'
} as const;

/**
 * CSS classes used in the list component
 */
export const LIST_CLASSES = {
  /** Container element */
  CONTAINER: 'list',
  /** List element */
  LIST: 'list',
  /** List item */
  ITEM: 'list__item',
  /** Selected list item */
  SELECTED: 'list__item--selected',
  /** Loading indicator */
  LOADING: 'list--loading',
  /** Empty state */
  EMPTY: 'list--empty'
} as const;