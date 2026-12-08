// From md3.io's docs audit: configs the runtime takes and the types
// refused.
import { createButtonGroup, createDrawer } from "../../src";
import { createSegmentedButton } from "../../src/components/segmented-button";

// The segmented button's mode and density as string values.
export const segmented = createSegmentedButton({ mode: "multi", density: "compact", segments: [{ text: "A" }] });

// A connected button group's selection and density as string values.
export const connected = createButtonGroup({ kind: "connected", selection: "multi", density: "compact", buttons: [{ text: "A" }] });

// The drawer's accessible name.
export const drawer = createDrawer({ ariaLabel: "Mail folders" });

// A value outside the union is still refused.
// @ts-expect-error: "several" is not a selection mode
export const wrong = createButtonGroup({ selection: "several", buttons: [] });
// @ts-expect-error: "several" is not a selection mode
export const wrongMode = createSegmentedButton({ mode: "several", segments: [] });
