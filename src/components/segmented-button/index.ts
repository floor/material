// src/components/segmented-button/index.ts

/**
 * Segmented button component exports
 *
 * Deprecated from the start: Material 3 Expressive replaces segmented buttons
 * with connected button groups (createButtonGroup with kind: "connected").
 * They are kept for apps that still follow the Material 3 baseline.
 *
 * @packageDocumentation
 */

/**
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export { default, default as createSegmentedButton } from "./segmented-button";
/**
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export { createSegment } from "./segment";
export { SelectionMode, Density } from "./types";
export type {
  SegmentedButtonConfig,
  SegmentedButtonComponent,
  SegmentedButtonEvent,
  SegmentedButtonEventType,
  SegmentConfig,
  Segment,
} from "./types";

// Constants are on 'material/components/segmented-button/constants'
