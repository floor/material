/**
 * Selection modes for segmented buttons
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const SEGMENTED_BUTTON_MODES: {
    /** Only one segment can be selected at a time */
    readonly SINGLE: "single";
    /** Multiple segments can be selected */
    readonly MULTI: "multi";
};
/**
 * Density levels for segmented buttons.
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const SEGMENTED_BUTTON_DENSITY: {
    /** 40dp */
    readonly DEFAULT: "default";
    /** 36dp */
    readonly COMFORTABLE: "comfortable";
    /** 32dp */
    readonly COMPACT: "compact";
};
/**
 * Segmented button events
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const SEGMENTED_BUTTON_EVENTS: {
    /** Fired when a click changes the selection */
    readonly CHANGE: "change";
};
/**
 * Default configuration values
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const SEGMENTED_BUTTON_DEFAULTS: {
    /** Default selection mode */
    readonly MODE: "single";
    /** Default density level */
    readonly DENSITY: "default";
    /** Whether ripple effect is enabled by default */
    readonly RIPPLE: true;
    /** How long, in milliseconds, a released wave lingers */
    readonly RIPPLE_DURATION: 300;
};
/**
 * The checkmark a selected segment shows (Material Symbols "check", filled)
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const DEFAULT_CHECKMARK_ICON = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z\"/></svg>";
/**
 * Segmented button icons
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const SEGMENTED_BUTTON_ICONS: {
    /** Default checkmark icon (filled) */
    readonly CHECKMARK: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z\"/></svg>";
};
/**
 * CSS classes for segmented button elements, without the prefix
 * @deprecated Use the connected button group (createButtonGroup with kind: "connected" / <m-button-group kind="connected">) instead; segmented buttons are no longer recommended in M3 Expressive.
 */
export declare const SEGMENTED_BUTTON_CLASSES: {
    /** Container element */
    readonly CONTAINER: "segmented-button";
    /** Individual segment, a native button */
    readonly SEGMENT: "segmented-button__segment";
    /** Also on each segment: names it as the button */
    readonly BUTTON: "segmented-button__button";
    /** Selected segment */
    readonly SELECTED: "segmented-button__segment--selected";
    /** The segment's content: icon or checkmark, and label */
    readonly CONTENT: "segmented-button__content";
    /** The segment's icon */
    readonly ICON: "segmented-button__icon";
    /** The segment's label */
    readonly TEXT: "segmented-button__text";
    /** Checkmark before the label of a selected text-only segment */
    readonly CHECKMARK: "segmented-button__checkmark";
    /** Whole group disabled */
    readonly DISABLED: "segmented-button--disabled";
    /** Comfortable density */
    readonly COMFORTABLE_DENSITY: "segmented-button--density-comfortable";
    /** Compact density */
    readonly COMPACT_DENSITY: "segmented-button--density-compact";
};
