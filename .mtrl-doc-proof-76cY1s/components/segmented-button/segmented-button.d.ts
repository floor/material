import { SegmentedButtonConfig, SegmentedButtonComponent } from "./types.js";
/**
 * Creates a new Segmented Button component A row of two to five segments for selecting options, switching views or sorting, in single or multiple selection mode (Material 3 outlined segmented button: 40dp high, 1dp outline, full outer corners).
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 * @param config
 */
declare const createSegmentedButton: (config?: SegmentedButtonConfig) => SegmentedButtonComponent;
export default createSegmentedButton;
