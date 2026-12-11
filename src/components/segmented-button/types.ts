// src/components/segmented-button/types.ts

/**
 * Segmented button selection mode
 * @category Components
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export enum SelectionMode {
  /** Only one segment can be selected at a time */
  SINGLE = 'single',
  /** Multiple segments can be selected */
  MULTI = 'multi'
}

/**
 * Density options for segmented button. Density lowers the height only, 4dp
 * a step (40dp, 36dp, 32dp).
 * @category Components
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export enum Density {
  /** 40dp */
  DEFAULT = 'default',
  /** 36dp */
  COMFORTABLE = 'comfortable',
  /** 32dp */
  COMPACT = 'compact'
}

/**
 * Event types for segmented button
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export type SegmentedButtonEventType = 'change';

/**
 * Event data for segmented button events
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export interface SegmentedButtonEvent {
  /** The selected segments after the change */
  selected: Segment[];

  /** Values of the selected segments after the change */
  value: string[];

  /** Values of the selected segments before the change */
  oldValue: string[];
}

/**
 * Configuration for a single segment within a segmented button
 * @category Components
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export interface SegmentConfig {
  /**
   * Text content for the segment
   * @example 'Day'
   */
  text?: string;

  /**
   * Icon HTML content
   * @example '<svg>...</svg>'
   */
  icon?: string;

  /**
   * Whether this segment is initially selected
   * @default false
   */
  selected?: boolean;

  /**
   * Value associated with this segment. Defaults to its text.
   */
  value?: string;

  /**
   * Whether this segment is disabled
   * @default false
   */
  disabled?: boolean;

  /**
   * Accessible name. An icon-only segment needs one; without it the segment
   * is named by its value.
   */
  ariaLabel?: string;

  /**
   * Additional CSS class names for this segment
   */
  class?: string;

  /**
   * Custom icon to display when segment is selected (replaces default checkmark)
   */
  checkmarkIcon?: string;
}

/**
 * Configuration interface for the Segmented Button component
 * @category Components
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export interface SegmentedButtonConfig {
  /**
   * Selection mode for the segmented button group
   * @default SelectionMode.SINGLE
   */
  // The enum or its string values, as the runtime takes.
  mode?: SelectionMode | `${SelectionMode}`;

  /**
   * Opt in to radio semantics in single mode and checkbox semantics in multi
   * mode. By default segments remain pressed buttons.
   * @default false
   */
  selectionSemantics?: boolean;

  /**
   * Array of segment configurations (two to five, per Material 3)
   */
  segments?: SegmentConfig[];

  /**
   * Component prefix for class names
   * @default 'mtrl'
   */
  prefix?: string;

  /**
   * Component name used in class generation
   */
  componentName?: string;

  /**
   * Whether the entire segmented button is initially disabled
   * @default false
   */
  disabled?: boolean;

  /**
   * Additional CSS class for the segmented button container
   */
  class?: string;

  /**
   * Accessible label for the group
   * @default 'Segmented button'
   */
  ariaLabel?: string;

  /**
   * Whether to enable ripple effect
   * @default true
   */
  ripple?: boolean;

  /**
   * Density: lowers the height 4dp a step
   * @default Density.DEFAULT
   */
  density?: Density | `${Density}`;

  /**
   * Ripple effect configuration
   */
  rippleConfig?: {
    /** How long, in milliseconds, a released wave lingers before it is removed */
    duration?: number;
  };

  /**
   * Listeners registered at creation, ahead of any listener added afterwards.
   */
  on?: {
    [key in SegmentedButtonEventType]?: (event: SegmentedButtonEvent) => void;
  };
}

/**
 * Interface for a segment within a segmented button
 * @category Components
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export interface Segment {
  /** The segment's DOM element */
  element: HTMLElement;

  /** The segment's value */
  value: string;

  /**
   * Gets whether the segment is selected
   */
  isSelected: () => boolean;

  /**
   * Sets the segment's selected state
   * @param selected - Whether the segment should be selected
   */
  setSelected: (selected: boolean) => void;

  /**
   * Gets whether the segment is disabled
   */
  isDisabled: () => boolean;

  /**
   * Sets the segment's disabled state
   * @param disabled - Whether the segment should be disabled
   */
  setDisabled: (disabled: boolean) => void;

  /**
   * Destroys the segment and cleans up resources
   */
  destroy: () => void;
}

/**
 * Segmented Button component interface
 * @category Components
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export interface SegmentedButtonComponent {
  /** The component's container DOM element */
  element: HTMLElement;

  /** Array of segment objects */
  segments: Segment[];

  /**
   * Gets the selected segment(s)
   * @returns An array of selected segments
   */
  getSelected: () => Segment[];

  /**
   * Gets the values of selected segment(s)
   * @returns An array of selected segment values
   */
  getValue: () => string[];

  /**
   * Selects a segment by its value. Silent: only a click emits `change`.
   * A value no segment carries clears the selection, with a warning in
   * development.
   * @param value - The value of the segment to select
   * @returns The SegmentedButtonComponent for chaining
   */
  select: (value: string) => SegmentedButtonComponent;

  /**
   * Deselects a segment by its value. Silent
   * @param value - The value of the segment to deselect
   * @returns The SegmentedButtonComponent for chaining
   */
  deselect: (value: string) => SegmentedButtonComponent;

  /**
   * Enables the segmented button
   * @returns The SegmentedButtonComponent for chaining
   */
  enable: () => SegmentedButtonComponent;

  /**
   * Disables the segmented button
   * @returns The SegmentedButtonComponent for chaining
   */
  disable: () => SegmentedButtonComponent;

  /**
   * Whether the whole segmented button is disabled
   */
  isDisabled: () => boolean;

  /**
   * Enables a specific segment by its value
   * @param value - The value of the segment to enable
   * @returns The SegmentedButtonComponent for chaining
   */
  enableSegment: (value: string) => SegmentedButtonComponent;

  /**
   * Disables a specific segment by its value
   * @param value - The value of the segment to disable
   * @returns The SegmentedButtonComponent for chaining
   */
  disableSegment: (value: string) => SegmentedButtonComponent;

  /**
   * Sets the density of the segmented button
   * @param density - The density level to set
   * @returns The SegmentedButtonComponent for chaining
   */
  setDensity: (density: Density | `${Density}`) => SegmentedButtonComponent;

  /**
   * Gets the current density setting
   * @returns The current density
   */
  getDensity: () => `${Density}`;

  /**
   * Adds an event listener to the segmented button
   * @param event - Event name ('change')
   * @param handler - Event handler function
   * @returns The SegmentedButtonComponent for chaining
   */
  on: (event: SegmentedButtonEventType, handler: (event: SegmentedButtonEvent) => void) => SegmentedButtonComponent;

  /**
   * Removes an event listener from the segmented button
   * @param event - Event name
   * @param handler - Event handler function
   * @returns The SegmentedButtonComponent for chaining
   */
  off: (event: SegmentedButtonEventType, handler: (event: SegmentedButtonEvent) => void) => SegmentedButtonComponent;

  /**
   * Destroys the component and cleans up resources
   */
  destroy: () => void;
}
