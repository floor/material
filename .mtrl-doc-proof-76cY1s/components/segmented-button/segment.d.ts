import { SegmentConfig, Segment, SegmentedButtonConfig } from "./types.js";
/**
 * Creates a segment for the segmented button: a native `<button>` that carries only the segmented button's own classes, so its look never depends on another component's stylesheet.
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 * @param config
 * @param container
 * @param prefix
 * @param groupDisabled
 * @param options
 */
export declare const createSegment: (config: SegmentConfig, container: HTMLElement, prefix: string, groupDisabled?: boolean, options?: Pick<SegmentedButtonConfig, "ripple" | "rippleConfig">) => Segment;
