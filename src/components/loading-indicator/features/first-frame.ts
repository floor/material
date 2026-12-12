// src/components/loading-indicator/features/first-frame.ts
//
// The server's first frame. A canvas cannot paint without a 2D context, so a
// page whose scripts are blocked would show an empty box until the script
// runs. The frame the canvas paints first is the same outline, serialised as
// an SVG polygon: the points come from the shared outline maths, the fill is
// currentColor, which is the `color` the canvas reads from the element, and
// the rotation is part of the frame. On upgrade attachShadow discards the
// declarative root, so the canvas replaces it in the same box.
import type { RadialProfile } from "../../../core/shapes/material";
import { indicatorOutline, type Frame } from "./outline";

export const loadingFirstFrame = (
  doc: Document,
  size: number,
  shapes: readonly RadialProfile[],
  frame: Frame
): SVGSVGElement => {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("data-mtrl-first-frame", "");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("style", "position:absolute;inset-block-start:0;inset-inline-start:0;pointer-events:none");

  const points = indicatorOutline(shapes, frame, size);
  if (points.length === 0) return svg;
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(3)} ${point.y.toFixed(3)}`).join("") + "Z"
  );
  path.setAttribute("fill", "currentColor");
  svg.appendChild(path);
  return svg;
};
