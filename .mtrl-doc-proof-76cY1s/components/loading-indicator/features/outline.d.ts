import type { RadialProfile } from "../../../core/shapes/material.js";
/** A frame: which morph, how far along it, and the rotation in degrees */
export interface Frame {
    /** Index of the shape the morph starts from */
    index: number;
    /** 0 at the shape, 1 at the next; may overshoot */
    progress: number;
    /** Clockwise rotation in degrees */
    rotation: number;
}
/** A point of the filled outline, in the canvas's CSS pixels */
export interface OutlinePoint {
    x: number;
    y: number;
}
/** The filled outline of a frame, at a canvas `size` in CSS pixels */
export declare const indicatorOutline: (shapes: readonly RadialProfile[], frame: Frame, size: number) => OutlinePoint[];
