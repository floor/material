// src/components/shape/shape.ts
import { createBase, withElement } from "../../core/compose/component";
import { pipe } from "../../core/compose/pipe";
import { materialShapePath, type MaterialShapeName } from "../../core/shapes/material";
import type { ShapeComponent, ShapeConfig } from "./types";

let nextShapeId = 0;

const normalizeSize = (size: number | string): string => {
  if (typeof size === "number") {
    if (!Number.isFinite(size) || size <= 0) {
      throw new RangeError("Shape size must be a positive finite number.");
    }
    return `${size}px`;
  }
  if (!size.trim()) throw new TypeError("Shape size cannot be empty.");
  return size;
};

/**
 * Creates a Material 3 Expressive shape container.
 *
 * The component uses the library's existing MaterialShapes geometry and
 * clips its children with an SVG clipPath in objectBoundingBox coordinates.
 * The clipping path therefore scales with the element without a dependency
 * on an external shape package.
 *
 * @example
 * ```ts
 * import { createShape } from "material";
 *
 * const avatar = createShape({
 *   name: "sunny",
 *   size: 96,
 *   content: Object.assign(document.createElement("img"), {
 *     src: "/avatar.webp",
 *     alt: "Profile",
 *   }),
 * });
 * document.body.append(avatar.element);
 *
 * // Morph the clipping boundary while keeping the content in place.
 * avatar.setShape("heart");
 * ```
 */
const createShape = (config: ShapeConfig = {}): ShapeComponent => {
  const name = config.name ?? "circle";
  const size = config.size ?? 48;
  const color = config.color ?? "";
  const clipId = `mtrl-shape-clip-${++nextShapeId}`;

  const component = pipe(
    createBase,
    withElement({
      tag: "div",
      componentName: config.componentName ?? "shape",
      className: config.class,
    }),
  )({
    ...config,
    prefix: config.prefix ?? "mtrl",
    componentName: config.componentName ?? "shape",
  }) as ShapeComponent;

  const element = component.element;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.style.width = "0";
  svg.style.height = "0";
  svg.style.overflow = "hidden";

  const defs = document.createElementNS(svgNS, "defs");
  const clipPath = document.createElementNS(svgNS, "clipPath");
  clipPath.setAttribute("id", clipId);
  clipPath.setAttribute("clipPathUnits", "objectBoundingBox");
  const path = document.createElementNS(svgNS, "path");
  clipPath.append(path);
  defs.append(clipPath);
  svg.append(defs);

  let currentName: MaterialShapeName = name;
  let currentSize: number | string = size;
  let currentColor = color;

  const applyShape = (nextName: MaterialShapeName): void => {
    // materialShapePath throws for an unsupported runtime value.
    const d = materialShapePath(nextName);
    path.setAttribute("d", d);
    currentName = nextName;
    element.dataset.shape = nextName;
  };

  const applySize = (nextSize: number | string): void => {
    const cssSize = normalizeSize(nextSize);
    element.style.setProperty("--mtrl-shape-size", cssSize);
    currentSize = nextSize;
  };

  const applyColor = (nextColor: string): void => {
    currentColor = nextColor;
    if (nextColor) {
      element.style.setProperty("--mtrl-shape-container-color", nextColor);
    } else {
      element.style.removeProperty("--mtrl-shape-container-color");
    }
  };

  element.style.position = "relative";
  element.style.display = "inline-block";
  element.style.overflow = "hidden";
  element.style.width = "var(--mtrl-shape-size, 48px)";
  element.style.height = "var(--mtrl-shape-size, 48px)";
  element.style.backgroundColor =
    "var(--mtrl-shape-container-color, var(--mtrl-sys-color-primary, currentColor))";
  element.style.clipPath = `url(#${clipId})`;
  element.style.setProperty('-webkit-clip-path', `url(#${clipId})`);
  element.append(svg);

  applyShape(name);
  applySize(size);
  applyColor(color);

  const setContent = (content: Node | string | null): ShapeComponent => {
    // Keep the SVG definitions in the element while replacing visible content.
    for (const child of Array.from(element.childNodes)) {
      if (child !== svg) child.remove();
    }
    if (typeof content === "string") {
      element.append(document.createTextNode(content));
    } else if (content) {
      element.append(content);
    }
    return component;
  };

  if (config.content !== undefined) setContent(config.content);

  return Object.assign(component, {
    setShape(nextName: MaterialShapeName) {
      applyShape(nextName);
      return component;
    },
    getShape() {
      return currentName;
    },
    setSize(nextSize: number | string) {
      applySize(nextSize);
      return component;
    },
    getSize() {
      return currentSize;
    },
    setColor(nextColor: string) {
      applyColor(nextColor);
      return component;
    },
    getColor() {
      return currentColor;
    },
    setContent,
  }) as ShapeComponent;
};

export default createShape;
export { createShape };
