// test/core/shape-morph.test.ts
//
// Public shape morph (`morph`) and `RoundedPolygon.features` run-length metadata (#2083).
import { describe, expect, test } from "bun:test";
import {
  materialShape,
  morph,
  normalizePolygon,
  pointOnCurve,
  polygonBounds,
  polygonClip,
  polygonPath,
  rectangle,
  rotatePolygon,
  roundedPolygon,
  scalePolygon,
  shapeBurst,
  shapeCircle,
  shapeClover4Leaf,
  shapeCookie4Sided,
  shapeCookie9Sided,
  shapeHeart,
  shapeSoftBurst,
  shapeSquare,
  shapeSunny,
  type Cubic,
  type MaterialShapeName,
  type PolygonFeature,
  type PolygonMorph,
  type RoundedPolygon,
} from "../../src/core/shapes";
import fixture from "../fixtures/material-shapes.json";

const names = Object.keys(fixture.shapes) as MaterialShapeName[];

const contiguous = (cubics: readonly Cubic[]): boolean =>
  cubics.length > 0 && cubics.every((c, i) => {
    const prev = cubics[(i + cubics.length - 1) % cubics.length]!;
    return c.every(Number.isFinite)
      && Math.abs(c[0] - prev[6]) < 1e-3
      && Math.abs(c[1] - prev[7]) < 1e-3;
  });

const samplePoints = (polygon: RoundedPolygon): [number, number][] => {
  const pts: [number, number][] = [];
  for (const c of polygon.cubics) {
    const chord = Math.hypot(c[6] - c[0], c[7] - c[1]);
    const steps = Math.max(8, Math.ceil(chord * 500));
    for (let k = 0; k < steps; k++) {
      const [x, y] = pointOnCurve(c, k / steps);
      pts.push([x, y]);
    }
  }
  return pts;
};

/** Symmetric Hausdorff distance between two finely sampled outlines. */
const outlineDistance = (a: RoundedPolygon, b: RoundedPolygon): number => {
  const pa = samplePoints(a);
  const pb = samplePoints(b);
  const directed = (from: [number, number][], to: [number, number][]) => {
    let worst = 0;
    for (const [x0, y0] of from) {
      let best = Infinity;
      for (const [x1, y1] of to) {
        const d = Math.hypot(x0 - x1, y0 - y1);
        if (d < best) best = d;
      }
      if (best > worst) worst = best;
    }
    return worst;
  };
  return Math.max(directed(pa, pb), directed(pb, pa));
};

const featureCountSum = (features: readonly PolygonFeature[]): number =>
  features.reduce((sum, f) => sum + f.count, 0);

describe("RoundedPolygon.features", () => {
  test("all 35 Material shapes carry valid features after normalizePolygon", () => {
    for (const name of names) {
      const poly = materialShape(name);
      expect(poly.features, `${name} missing features`).toBeDefined();
      const features = poly.features!;
      expect(features.length, `${name} empty features`).toBeGreaterThan(0);
      expect(featureCountSum(features), `${name} feature count sum`).toBe(poly.cubics.length);
      expect(features.some((f) => f.kind === "corner"), `${name} has corners`).toBe(true);
      // Runs strictly alternate corner and edge in outline order.
      for (let i = 0; i < features.length; i++) {
        expect(features[i]!.kind, `${name} feature[${i}] alternation`).toBe(i % 2 === 0 ? "corner" : "edge");
      }
    }
  });

  test("a rectangle whose first corner radius exceeds its sides keeps alternating corner/edge runs with zero-count edges", () => {
    const overRounded = rectangle(2, 2, { radius: 2 });
    const features = overRounded.features!;
    expect(featureCountSum(features)).toBe(overRounded.cubics.length);
    for (let i = 0; i < features.length; i++) {
      expect(features[i]!.kind).toBe(i % 2 === 0 ? "corner" : "edge");
    }
    expect(features.some((f) => f.kind === "edge" && f.count === 0)).toBe(true);
    expect(features[features.length - 1]!.kind).toBe("corner");

    const at = morph(overRounded, shapeSunny());
    expect(contiguous(at(0).cubics)).toBe(true);
    expect(contiguous(at(0.5).cubics)).toBe(true);
    expect(contiguous(at(1).cubics)).toBe(true);
    expect(outlineDistance(at(0), overRounded)).toBeLessThan(2e-3);
  });

  test("concave Material shapes carry concave corners so cookies, bursts and clovers match valley to valley", () => {
    for (const name of [
      "sunny",
      "verySunny",
      "cookie4Sided",
      "cookie6Sided",
      "cookie7Sided",
      "cookie9Sided",
      "cookie12Sided",
      "clover4Leaf",
      "clover8Leaf",
      "burst",
      "softBurst",
      "boom",
      "softBoom",
      "flower",
      "heart",
    ] as const) {
      const poly = materialShape(name);
      const concave = poly.features!.filter((f) => f.kind === "corner" && !f.convex);
      expect(concave.length, `${name} should have concave corners`).toBeGreaterThan(0);
    }
  });

  test("transforms and normalizePolygon pass features untouched without flipping convex", () => {
    const base = roundedPolygon([1, 1, -1, 1, -1, -1, 1, -1], { radius: 0.25 });
    expect(base.features).toBeDefined();
    const rotated = rotatePolygon(base, 45);
    const reflected = scalePolygon(base, -1, 1);
    const normalized = normalizePolygon(reflected);
    expect(rotated.features).toBe(base.features);
    expect(reflected.features).toBe(base.features);
    expect(normalized.features).toBe(base.features);
  });

  test("convexity is computed against the polygon's own signed area (CW and CCW agree)", () => {
    const cw = roundedPolygon([1, 1, -1, 1, -1, -1, 1, -1], { radius: 0.2 });
    const ccw = roundedPolygon([1, 1, 1, -1, -1, -1, -1, 1], { radius: 0.2 });
    const cwCorners = cw.features!.filter((f) => f.kind === "corner");
    const ccwCorners = ccw.features!.filter((f) => f.kind === "corner");
    expect(cwCorners.every((f) => f.convex)).toBe(true);
    expect(ccwCorners.every((f) => f.convex)).toBe(true);
  });
});

describe("morph(from, to)", () => {
  test("returns a PolygonMorph with matched cubic count at 0, intermediate, 1, and overshoot, and no features", () => {
    const from = shapeCircle();
    const to = shapeSunny();
    const at: PolygonMorph = morph(from, to);
    const p0 = at(0);
    const pHalf = at(0.5);
    const p1 = at(1);
    const pOver = at(1.15);

    expect(p0).not.toBe(from);
    expect(p1).not.toBe(to);
    expect(p0.features).toBeUndefined();
    expect(pHalf.features).toBeUndefined();
    expect(p1.features).toBeUndefined();
    expect(pOver.features).toBeUndefined();

    const n = p0.cubics.length;
    expect(n).toBeGreaterThanOrEqual(Math.max(from.cubics.length, to.cubics.length));
    expect(pHalf.cubics.length).toBe(n);
    expect(p1.cubics.length).toBe(n);
    expect(pOver.cubics.length).toBe(n);

    for (const poly of [p0, pHalf, p1, pOver]) {
      expect(contiguous(poly.cubics)).toBe(true);
    }

    // Exact geometric outlines at 0 and 1
    expect(outlineDistance(p0, from)).toBeLessThan(2e-3);
    expect(outlineDistance(p1, to)).toBeLessThan(2e-3);

    // Matching polygonClip command structure across progresses
    const countCurves = (clip: string) => (clip.match(/curve to /g) ?? []).length;
    expect(countCurves(polygonClip(p0))).toBe(n);
    expect(countCurves(polygonClip(pHalf))).toBe(n);
    expect(countCurves(polygonClip(p1))).toBe(n);
    expect(polygonPath(p0, 48).startsWith("M")).toBe(true);
    expect(polygonPath(p1, 48).endsWith("Z")).toBe(true);
  });

  test("morphs representative Material pairs cleanly without NaN or broken contours", () => {
    const pairs: [RoundedPolygon, RoundedPolygon][] = [
      [shapeCircle(), shapeSquare()],
      [shapeSquare(), shapeHeart()],
      [shapeCookie4Sided(), shapeCookie9Sided()],
      [shapeBurst(), shapeSoftBurst()],
      [shapeSoftBurst(), shapeClover4Leaf()],
      [materialShape("pixelCircle"), materialShape("pixelTriangle")],
      [materialShape("bun"), materialShape("flower")],
      [shapeSunny(), shapeSunny()],
    ];
    for (const [from, to] of pairs) {
      const at = morph(from, to);
      const p0 = at(0);
      const pMid = at(0.5);
      const p1 = at(1);
      expect(contiguous(p0.cubics)).toBe(true);
      expect(contiguous(pMid.cubics)).toBe(true);
      expect(contiguous(p1.cubics)).toBe(true);
      expect(p0.cubics.length).toBe(pMid.cubics.length);
      expect(pMid.cubics.length).toBe(p1.cubics.length);
      expect(outlineDistance(p0, from)).toBeLessThan(5e-3);
      expect(outlineDistance(p1, to)).toBeLessThan(5e-3);
    }
  });

  test("ignores missing, mismatched, or non-alternating features and falls back to arc-length mapping", () => {
    const fromNoFeatures: RoundedPolygon = {
      cubics: shapeCircle().cubics,
      centerX: shapeCircle().centerX,
      centerY: shapeCircle().centerY,
    };
    const toBadCount: RoundedPolygon = {
      cubics: shapeSquare().cubics,
      centerX: shapeSquare().centerX,
      centerY: shapeSquare().centerY,
      features: [{ kind: "corner", convex: true, count: 999 }],
    };
    const toNonAlternating: RoundedPolygon = {
      cubics: shapeSquare().cubics,
      centerX: shapeSquare().centerX,
      centerY: shapeSquare().centerY,
      features: [
        { kind: "corner", convex: true, count: 4 },
        { kind: "corner", convex: true, count: shapeSquare().cubics.length - 4 },
      ],
    };
    for (const target of [toBadCount, toNonAlternating]) {
      const at = morph(fromNoFeatures, target);
      const p0 = at(0);
      const pMid = at(0.5);
      const p1 = at(1);
      expect(contiguous(p0.cubics)).toBe(true);
      expect(contiguous(pMid.cubics)).toBe(true);
      expect(contiguous(p1.cubics)).toBe(true);
      expect(outlineDistance(p0, fromNoFeatures)).toBeLessThan(2e-3);
      expect(outlineDistance(p1, target)).toBeLessThan(2e-3);
    }
  });

  test("all 595 unordered pairs of the 35 shapes keep constant cubic count and closed outlines (puffy and pixelTriangle first)", () => {
    const ordered: MaterialShapeName[] = [
      "puffy",
      "pixelTriangle",
      ...names.filter((n) => n !== "puffy" && n !== "pixelTriangle"),
    ];
    expect(ordered).toHaveLength(35);

    const shapes = ordered.map((n) => materialShape(n));
    const progresses = [0, 0.25, 0.5, 0.75, 1, 1.1];
    let pairCount = 0;

    for (let i = 0; i < shapes.length; i++) {
      for (let j = i + 1; j < shapes.length; j++) {
        pairCount++;
        const from = shapes[i]!;
        const to = shapes[j]!;
        const at = morph(from, to);
        let expectedCubics: number | undefined;
        for (const p of progresses) {
          const poly = at(p);
          if (expectedCubics === undefined) {
            expectedCubics = poly.cubics.length;
            expect(expectedCubics).toBeGreaterThanOrEqual(
              Math.max(from.cubics.length, to.cubics.length),
            );
          } else {
            expect(poly.cubics.length).toBe(expectedCubics);
          }
          expect(contiguous(poly.cubics)).toBe(true);
          const [minX, minY, maxX, maxY] = polygonBounds(poly);
          expect(maxX - minX).toBeGreaterThan(0);
          expect(maxY - minY).toBeGreaterThan(0);
        }
      }
    }
    expect(pairCount).toBe(595);
  });
});
