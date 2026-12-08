/** Segmented button component exports Deprecated from the start: Material 3 Expressive replaces segmented buttons with connected button groups (createButtonGroup with kind: "connected"). */
/** @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive. */
export { default, default as createSegmentedButton } from "./segmented-button.js";
/** @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive. */
export { createSegment } from "./segment.js";
export { SelectionMode, Density } from "./types.js";
export type { SegmentedButtonConfig, SegmentedButtonComponent, SegmentedButtonEvent, SegmentedButtonEventType, SegmentConfig, Segment, } from "./types.js";
