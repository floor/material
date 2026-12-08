import { type RadialProfile, type MaterialShapeName } from "../../../core/shapes/material.js";
import { BaseComponent, LoadingIndicatorConfig } from "../types.js";
import { type Frame } from "./outline.js";
export type { Frame } from "./outline.js";
export interface Renderer {
    /** Draws one frame with the given shape sequence */
    draw: (shapes: readonly RadialProfile[], frame: Frame) => void;
    /** Resizes the canvas to the element's size */
    resize: (size: number) => void;
    /** Re-reads the indicator colour from the element's computed style */
    refreshColor: () => void;
    /** The last frame drawn, redrawn on resize and theme change */
    redraw: () => void;
    /** Profiles for a shape sequence, cached per name */
    profiles: (names: readonly MaterialShapeName[]) => RadialProfile[];
}
/**
 * Adds the canvas and the drawing routine
 * @param config
 */
export declare const withRenderer: (config: LoadingIndicatorConfig) => (component: BaseComponent) => BaseComponent;
