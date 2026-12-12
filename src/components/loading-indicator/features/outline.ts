// src/components/loading-indicator/features/outline.ts
//
// The indicator's outline for one frame, shared by the canvas (which draws it
// as a filled path) and the server's first frame (which serialises the same
// points as an SVG polygon). The scale follows Compose's calculateScaleFactor:
// the spikiest shape's farthest point reaches the 38/48 active indicator
// circle, so every shape fits while it rotates.
import { LOADING_INDICATOR_DEFAULTS } from "../constants";
import type { RadialProfile } from "../../../core/shapes/material";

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
export const indicatorOutline = (
  shapes: readonly RadialProfile[],
  frame: Frame,
  size: number
): OutlinePoint[] => {
  if (shapes.length === 0 || size <= 0) return [];
  const from = shapes[frame.index % shapes.length]!;
  const to = shapes[(frame.index + 1) % shapes.length]!;
  const samples = from.radii.length;
  let maxRadius = 0;
  for (const shape of shapes) maxRadius = Math.max(maxRadius, shape.maxRadius);
  const scale = (size * (LOADING_INDICATOR_DEFAULTS.INDICATOR_SIZE / LOADING_INDICATOR_DEFAULTS.SIZE)) / 2 / maxRadius;
  const center = size / 2;
  const rotation = (frame.rotation * Math.PI) / 180;
  const t = frame.progress;
  const points: OutlinePoint[] = [];
  for (let i = 0; i < samples; i++) {
    const r = (from.radii[i]! + (to.radii[i]! - from.radii[i]!) * t) * scale;
    const a = (i / samples) * Math.PI * 2 + rotation;
    points.push({ x: center + Math.cos(a) * r, y: center + Math.sin(a) * r });
  }
  return points;
};
