/**
 * Rounded polygons and the 35 Material 3 Expressive shapes (a port of the
 * geometry in androidx.graphics.shapes and Compose Material 3 MaterialShapes).
 *
 * API design rules:
 * 1. Two words, two layers: `polygon` is the geometry (`RoundedPolygon` is
 *    plain data, and `polygonPath`, `polygonClip`, `radialProfile`, transforms,
 *    and later morphs take any polygon); `shape` is Material's 35 (`shape(name)`
 *    returns a polygon, `shapeCircle()` ... `shapeHeart()` return one export
 *    each, and `shapePath(name, size)` / `shapeClip(name)` are shortcuts for
 *    `polygonPath(shape(name), size)` / `polygonClip(shape(name))`).
 * 2. Separate functions, not methods on the returned object and not one
 *    function with options: bundlers drop unused functions and the polygon
 *    stays plain data.
 * 3. Two by-name shortcuts only (`shapePath` and `shapeClip`). Everything
 *    else, now and later, takes polygons.
 * 4. One table of names behind `shape(name)`; `shapePath` and `shapeClip` go
 *    through it.
 *
 * Bundle size: importing `shape(name)` carries all 35 shapes (9,110 B raw /
 * 4,052 B gzip), while importing a single factory such as `shapeCircle` carries
 * only that shape (4,811 B raw / 2,224 B gzip — a difference of 4,299 B raw /
 * 1,828 B gzip).
 *
 * @module core/shapes
 */

export type { Cubic, Point, PointTransformer } from './cubic';
export { straightLine, circularArc, pointOnCurve, cubicBounds, splitCubic } from './cubic';
export type { CornerRounding, PolygonFeature, RoundedPolygon } from './polygon';
export {
  UNROUNDED,
  roundedPolygon,
  rectangle,
  regularPolygon,
  circle,
  star,
  transformPolygon,
  rotatePolygon,
  scalePolygon,
  polygonBounds,
  polygonMaxRadius,
  normalizePolygon,
} from './polygon';
export type { PolygonMorph } from './morph';
export { morph } from './morph';
export type { ShapeName, MaterialShapeName, RadialProfile } from './material';
export {
  shape,
  shapePath,
  materialShape,
  materialShapePath,
  polygonClip,
  polygonPath,
  shapeClip,
  radialProfile,
  shapeCircle,
  shapeSquare,
  shapeSlanted,
  shapeArch,
  shapeFan,
  shapeArrow,
  shapeSemiCircle,
  shapeOval,
  shapePill,
  shapeTriangle,
  shapeDiamond,
  shapeClamShell,
  shapePentagon,
  shapeGem,
  shapeSunny,
  shapeVerySunny,
  shapeCookie4Sided,
  shapeCookie6Sided,
  shapeCookie7Sided,
  shapeCookie9Sided,
  shapeCookie12Sided,
  shapeGhostish,
  shapeClover4Leaf,
  shapeClover8Leaf,
  shapeBurst,
  shapeSoftBurst,
  shapeBoom,
  shapeSoftBoom,
  shapeFlower,
  shapePuffy,
  shapePuffyDiamond,
  shapePixelCircle,
  shapePixelTriangle,
  shapeBun,
  shapeHeart,
} from './material';
