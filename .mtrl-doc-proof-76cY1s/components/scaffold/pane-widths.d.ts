export declare const WIDTHS_ATTRIBUTE = "data-scaffold-widths";
export declare const TWO_PANE_MIN_WIDTH = "two-pane-min-width";
export declare const FIXED_PANE_WIDTH = "fixed-pane-width";
export declare const EXTRA_WIDTH = "extra-width";
export declare const EXTRA_WIDTH_OPTION = "--mtrl-scaffold-extra-width-option";
export interface PaneWidths {
    min?: number;
    fixed?: number;
}
/** Only bounded whole pixels reach the literal CSS queries. */
export declare const paneWidth: (value: unknown) => number | undefined;
export declare const warnPaneWidth: () => void;
export declare const paneWidths: (min: unknown, fixed: unknown, warn?: () => void) => PaneWidths | undefined;
export declare const widthKey: ({ min, fixed }: PaneWidths) => string;
/** Parses a `data-scaffold-widths` attribute (`"<min>-<fixed>"`) back into `PaneWidths`. */
export declare const parseWidthsAttr: (attr: string | null) => PaneWidths | undefined;
/** Minimum frame width at which two panes first fit without a leading rail. */
export declare const mediumTwoPaneThreshold: (layout: string, widths?: PaneWidths) => number;
/** The untransformed content width tested by the scaffold's container queries. */
export declare const frameLayoutWidth: (frame: HTMLElement) => number;
/** The same scoped rules for a constructed sheet and the served shadow root. */
export declare const paneWidthRules: (widths: PaneWidths, navigation?: boolean) => string;
