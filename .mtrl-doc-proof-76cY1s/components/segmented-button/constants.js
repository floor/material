export const SEGMENTED_BUTTON_MODES = {
    SINGLE: "single",
    MULTI: "multi",
};
export const SEGMENTED_BUTTON_DENSITY = {
    DEFAULT: "default",
    COMFORTABLE: "comfortable",
    COMPACT: "compact",
};
export const SEGMENTED_BUTTON_EVENTS = {
    CHANGE: "change",
};
export const SEGMENTED_BUTTON_DEFAULTS = {
    MODE: SEGMENTED_BUTTON_MODES.SINGLE,
    DENSITY: SEGMENTED_BUTTON_DENSITY.DEFAULT,
    RIPPLE: true,
    RIPPLE_DURATION: 300,
};
export const DEFAULT_CHECKMARK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`;
export const SEGMENTED_BUTTON_ICONS = {
    CHECKMARK: DEFAULT_CHECKMARK_ICON,
};
export const SEGMENTED_BUTTON_CLASSES = {
    CONTAINER: "segmented-button",
    SEGMENT: "segmented-button__segment",
    BUTTON: "segmented-button__button",
    SELECTED: "segmented-button__segment--selected",
    CONTENT: "segmented-button__content",
    ICON: "segmented-button__icon",
    TEXT: "segmented-button__text",
    CHECKMARK: "segmented-button__checkmark",
    DISABLED: "segmented-button--disabled",
    COMFORTABLE_DENSITY: "segmented-button--density-comfortable",
    COMPACT_DENSITY: "segmented-button--density-compact",
};
