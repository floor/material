/**
 * `<m-segmented-button>` with `<m-segment>` children.
 * @deprecated Use the connected button group (createButtonGroup with
 * kind: "connected" / `<m-button-group kind="connected">`) instead; segmented
 * buttons are no longer recommended in M3 Expressive.
 * An opt-in entry, outside `material/elements` and its registry: import it
 * from `material/components/segmented-button/element` with the element CSS
 * `material/elements/css/segmented-button` and the shadow base
 * `material/elements/css/ripple`, which every element's shadow root adopts.
 */
import type { SegmentedButtonComponent } from "./types.js";
import { type Config, type DefineOptions, type ElementAttributes, type ElementHost, type ElementInstance } from "../../elements/define.js";
/**
 * The live selection: one value or none in a single element, several in a multi one.
 * @deprecated Use ButtonGroupValue with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentedButtonValue = string | string[] | null;
declare const segmentedButtonSpec: {
    name: string;
    create: (config: Config) => SegmentedButtonComponent;
    styles: string[];
    hostStyles: string;
    attributes: {
        mode: {
            type: "string";
            config: string;
        };
        density: {
            type: "string";
            config: string;
            update: (c: SegmentedButtonComponent, v: import("../../elements/define.js").AttributeValue) => undefined;
        };
        disabled: {
            type: "boolean";
            config: string;
            update: (c: SegmentedButtonComponent, _v: import("../../elements/define.js").AttributeValue, host: HTMLElement) => void;
        };
        "aria-label": {
            type: "string";
            config: string;
            update: (c: SegmentedButtonComponent, v: import("../../elements/define.js").AttributeValue) => void;
        };
        value: {
            type: "string";
            update: (c: SegmentedButtonComponent, v: import("../../elements/define.js").AttributeValue) => void;
        };
    };
    properties: {
        value: {
            get: (c: SegmentedButtonComponent) => SegmentedButtonValue;
            set: (c: SegmentedButtonComponent, v: unknown) => void;
        };
    };
    model: "value";
    events: {
        change: {
            detail: (payload: unknown) => {
                value: string | string[];
            };
        };
    };
    config: (host: HTMLElement) => Config;
    observeChildren: (host: ElementHost<SegmentedButtonComponent>, component: SegmentedButtonComponent) => boolean;
};
/**
 * The `<m-segmented-button>` element.
 * @deprecated Use the connected button group (buttonGroupElement,
 * `<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export declare const segmentedButtonElement: import("../../elements/define.js").ElementDefinition<SegmentedButtonComponent>;
/**
 * @deprecated Use ButtonGroupSpec with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentedButtonSpec = typeof segmentedButtonSpec;
/**
 * `<m-segmented-button>` as a ref or a query returns it.
 * @deprecated Use ButtonGroupElement with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentedButtonElement = ElementInstance<SegmentedButtonSpec, SegmentedButtonComponent>;
/**
 * `<m-segment>` declares one segment and renders nothing.
 * @deprecated Use `<m-button-group-item>` in a connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export declare const segmentDeclaration: {
    readonly name: "segment";
    readonly attributes: {
        readonly value: {
            readonly type: "string";
        };
        readonly label: {
            readonly type: "string";
        };
        /** Markup (HTML). */
        readonly icon: {
            readonly type: "string";
        };
        /** Markup (HTML). */
        readonly "checkmark-icon": {
            readonly type: "string";
        };
        readonly disabled: {
            readonly type: "boolean";
        };
        readonly selected: {
            readonly type: "boolean";
        };
    };
};
/**
 * @deprecated Use ButtonGroupItemAttributes with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentAttributes = ElementAttributes<typeof segmentDeclaration>;
/**
 * Registers `<m-segmented-button>` and `<m-segment>` (or with another prefix).
 * @deprecated Use defineButtonGroup and the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export declare const defineSegmentedButton: (options?: DefineOptions) => string;
declare global {
    /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
    interface HTMLElementTagNameMap {
        "m-segmented-button": SegmentedButtonElement;
        "m-segment": HTMLElement & SegmentAttributes;
    }
}
export {};
