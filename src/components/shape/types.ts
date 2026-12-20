// src/components/shape/types.ts
import type { BaseComponent, ElementComponent } from "../../core/compose/component";
import type { MaterialShapeName } from "../../core/shapes/material";

/**
 * Configuration for a Material 3 Expressive shape container.
 *
 * The shape clips its children, so images, video, and other DOM content can
 * be placed inside the same shape boundary.
 */
export interface ShapeConfig {
  /** Material 3 shape name. Defaults to `circle`. */
  name?: MaterialShapeName;
  /** Width and height. Numbers are interpreted as CSS pixels. Defaults to 48. */
  size?: number | string;
  /** Container fill colour. Defaults to the theme's primary colour. */
  color?: string;
  /** Additional CSS class(es). */
  class?: string | string[];
  /** CSS class prefix. Defaults to `mtrl`. */
  prefix?: string;
  /** Initial child content. */
  content?: Node | string;
  /** Internal component name. */
  componentName?: string;
}

/** Public API of a Material 3 Expressive shape container. */
export interface ShapeComponent extends BaseComponent, ElementComponent {
  /** Changes the clipping shape. */
  setShape(name: MaterialShapeName): this;
  /** Returns the current clipping shape. */
  getShape(): MaterialShapeName;
  /** Changes width and height; a number is interpreted as pixels. */
  setSize(size: number | string): this;
  /** Returns the configured size. */
  getSize(): number | string;
  /** Changes the container fill colour. */
  setColor(color: string): this;
  /** Returns the configured fill colour, or an empty string when theme-driven. */
  getColor(): string;
  /** Replaces child content. Strings are inserted as text, not HTML. */
  setContent(content: Node | string | null): this;
}
